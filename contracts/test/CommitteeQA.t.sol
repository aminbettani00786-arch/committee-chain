// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test, console2} from "forge-std/Test.sol";
import {Committee} from "../src/Committee.sol";

contract ReentrancyAttacker {
    Committee public target;
    uint256 public attackCount;
    bool public attacked;

    constructor(Committee _target) {
        target = _target;
    }

    function attack() external {
        target.withdraw();
    }

    receive() external payable {
        if (!attacked) {
            attacked = true;
            attackCount++;
            target.withdraw();
        }
    }
}

contract ReentrancyReclaimAttacker {
    Committee public target;
    uint256 public committeeId;
    bool public attacked;

    constructor(Committee _target, uint256 _committeeId) {
        target = _target;
        committeeId = _committeeId;
    }

    function attack() external {
        target.reclaimDeposit(committeeId);
    }

    receive() external payable {
        if (!attacked) {
            attacked = true;
            target.reclaimDeposit(committeeId);
        }
    }
}

contract CommitteeQATest is Test {
    Committee public committeeContract;

    event CommitteeCreated(
        uint256 indexed id,
        address indexed creator,
        uint256 maxMembers,
        uint256 contributionAmount,
        uint256 roundDuration
    );
    event MemberJoined(uint256 indexed id, address indexed member);
    event MemberLeft(uint256 indexed id, address indexed member);
    event Contributed(uint256 indexed id, uint256 indexed round, address indexed member, uint256 amount);
    event Defaulted(uint256 indexed id, uint256 indexed round, address indexed member, uint256 amount);
    event RoundClosed(uint256 indexed id, uint256 indexed round, address indexed winner, uint256 amount);
    event Withdrawn(address indexed member, uint256 amount);
    event DepositReclaimed(uint256 indexed id, address indexed member, uint256 amount);

    function setUp() public {
        committeeContract = new Committee();
    }

    // -------------------------------------------------------------------------
    // 1. createCommittee Tests
    // -------------------------------------------------------------------------

    function test_QA_CreateCommittee_Valid() public {
        uint256 id0 = committeeContract.createCommittee(3, 1 ether, 3600);
        assertEq(id0, 0);

        uint256 id1 = committeeContract.createCommittee(10, 0.5 ether, 7200);
        assertEq(id1, 1);
        assertEq(committeeContract.committeeCount(), 2);

        Committee.Committee memory c = committeeContract.getCommittee(id0);
        assertEq(c.creator, address(this));
        assertEq(c.maxMembers, 3);
        assertEq(c.contributionAmount, 1 ether);
        assertEq(c.depositAmount, 2 ether);
        assertEq(c.roundDuration, 3600);
        assertEq(c.currentRound, 0);
        assertEq(c.roundStart, 0);
        assertEq(uint8(c.status), uint8(Committee.Status.Open));
        assertEq(c.members.length, 0);
    }

    function test_QA_CreateCommittee_Failures() public {
        // maxMembers < 2
        vm.expectRevert("Max members must be at least 2");
        committeeContract.createCommittee(1, 1 ether, 3600);

        vm.expectRevert("Max members must be at least 2");
        committeeContract.createCommittee(0, 1 ether, 3600);

        // contributionAmount == 0
        vm.expectRevert("Contribution must be > 0");
        committeeContract.createCommittee(3, 0, 3600);

        // roundDuration == 0
        vm.expectRevert("Round duration must be > 0");
        committeeContract.createCommittee(3, 1 ether, 0);
    }

    function test_QA_CreateCommittee_LargeValues() public {
        // Safe large contribution
        uint256 largeContribution = 1_000_000 ether;
        uint256 largeDuration = 365 days * 10;
        uint256 id = committeeContract.createCommittee(50, largeContribution, largeDuration);
        Committee.Committee memory c = committeeContract.getCommittee(id);
        assertEq(c.depositAmount, largeContribution * 49);

        // Overflow on depositAmount calculation reverts safely via checked math
        vm.expectRevert();
        committeeContract.createCommittee(type(uint256).max, 2, 3600);
    }

    // -------------------------------------------------------------------------
    // 2. Deposit Formula Tests
    // -------------------------------------------------------------------------

    function test_QA_DepositFormula_ExactRounds() public {
        uint256[4] memory sizes = [uint256(2), uint256(3), uint256(5), uint256(10)];
        uint256 contrib = 0.25 ether;

        for (uint256 i = 0; i < sizes.length; i++) {
            uint256 size = sizes[i];
            uint256 id = committeeContract.createCommittee(size, contrib, 1 days);
            Committee.Committee memory c = committeeContract.getCommittee(id);
            uint256 expectedDeposit = contrib * (size - 1);
            assertEq(c.depositAmount, expectedDeposit);

            address user = makeAddr(string(abi.encodePacked("user_", i)));
            vm.deal(user, 100 ether);

            // Too low reverts
            vm.prank(user);
            vm.expectRevert("Incorrect deposit amount");
            committeeContract.joinCommittee{value: expectedDeposit - 1}(id);

            // Too high reverts
            vm.prank(user);
            vm.expectRevert("Incorrect deposit amount");
            committeeContract.joinCommittee{value: expectedDeposit + 1}(id);

            // Exact passes
            vm.prank(user);
            committeeContract.joinCommittee{value: expectedDeposit}(id);
            assertEq(committeeContract.getDeposit(id, user), expectedDeposit);
        }
    }

    // -------------------------------------------------------------------------
    // 3. joinCommittee Tests
    // -------------------------------------------------------------------------

    function test_QA_Join_Order_And_Transitions() public {
        uint256 id = committeeContract.createCommittee(3, 1 ether, 1 days);
        uint256 deposit = 2 ether;

        address u1 = makeAddr("u1");
        address u2 = makeAddr("u2");
        address u3 = makeAddr("u3");
        address u4 = makeAddr("u4");
        vm.deal(u1, 10 ether);
        vm.deal(u2, 10 ether);
        vm.deal(u3, 10 ether);
        vm.deal(u4, 10 ether);

        // Non-existent ID
        vm.prank(u1);
        vm.expectRevert("Invalid committee id");
        committeeContract.joinCommittee{value: deposit}(999);

        // U1 joins
        vm.prank(u1);
        committeeContract.joinCommittee{value: deposit}(id);

        // Duplicate join
        vm.prank(u1);
        vm.expectRevert("Already a member");
        committeeContract.joinCommittee{value: deposit}(id);

        // U2 joins
        vm.prank(u2);
        committeeContract.joinCommittee{value: deposit}(id);

        // Check still Open, roundStart still 0
        Committee.Committee memory c = committeeContract.getCommittee(id);
        assertEq(uint8(c.status), uint8(Committee.Status.Open));
        assertEq(c.roundStart, 0);

        // U3 joins -> becomes Active exactly at block.timestamp
        vm.warp(50_000);
        vm.prank(u3);
        committeeContract.joinCommittee{value: deposit}(id);

        c = committeeContract.getCommittee(id);
        assertEq(uint8(c.status), uint8(Committee.Status.Active));
        assertEq(c.roundStart, 50_000);

        // Verify members array matches join order exactly
        address[] memory members = committeeContract.getMembers(id);
        assertEq(members.length, 3);
        assertEq(members[0], u1);
        assertEq(members[1], u2);
        assertEq(members[2], u3);

        // Joining full/active committee reverts
        vm.prank(u4);
        vm.expectRevert("Committee not open");
        committeeContract.joinCommittee{value: deposit}(id);
    }

    // -------------------------------------------------------------------------
    // 4. contribute Tests
    // -------------------------------------------------------------------------

    function test_QA_Contribute_Validations() public {
        uint256 id = committeeContract.createCommittee(2, 1 ether, 1 days);
        address u1 = makeAddr("u1");
        address u2 = makeAddr("u2");
        address outsider = makeAddr("outsider");
        vm.deal(u1, 10 ether);
        vm.deal(u2, 10 ether);
        vm.deal(outsider, 10 ether);

        // Contributing before Active reverts
        vm.prank(u1);
        committeeContract.joinCommittee{value: 1 ether}(id);
        vm.prank(u1);
        vm.expectRevert("Committee not active");
        committeeContract.contribute{value: 1 ether}(id);

        // u2 joins -> Active at timestamp 1000
        vm.warp(1000);
        vm.prank(u2);
        committeeContract.joinCommittee{value: 1 ether}(id);

        // Non-member contributing reverts
        vm.prank(outsider);
        vm.expectRevert("Not a member");
        committeeContract.contribute{value: 1 ether}(id);

        // Wrong amount (too low / too high)
        vm.prank(u1);
        vm.expectRevert("Incorrect contribution amount");
        committeeContract.contribute{value: 0.5 ether}(id);

        vm.prank(u1);
        vm.expectRevert("Incorrect contribution amount");
        committeeContract.contribute{value: 2 ether}(id);

        // Correct amount passes
        vm.prank(u1);
        committeeContract.contribute{value: 1 ether}(id);
        assertTrue(committeeContract.hasPaid(id, 0, u1));

        // Double contribute in same round reverts
        vm.prank(u1);
        vm.expectRevert("Already contributed for round");
        committeeContract.contribute{value: 1 ether}(id);

        // After round timer ended reverts
        vm.warp(1000 + 1 days);
        vm.prank(u2);
        vm.expectRevert("Round time ended");
        committeeContract.contribute{value: 1 ether}(id);
    }

    // -------------------------------------------------------------------------
    // 5. closeRound Tests
    // -------------------------------------------------------------------------

    function test_QA_CloseRound_Conditions() public {
        uint256 id = committeeContract.createCommittee(3, 1 ether, 1 days);
        uint256 deposit = 2 ether;
        address u1 = makeAddr("u1");
        address u2 = makeAddr("u2");
        address u3 = makeAddr("u3");
        address caller = makeAddr("caller");
        vm.deal(u1, 10 ether);
        vm.deal(u2, 10 ether);
        vm.deal(u3, 10 ether);

        vm.warp(2000);
        vm.prank(u1);
        committeeContract.joinCommittee{value: deposit}(id);
        vm.prank(u2);
        committeeContract.joinCommittee{value: deposit}(id);
        vm.prank(u3);
        committeeContract.joinCommittee{value: deposit}(id);

        // u1 and u2 pay, u3 hasn't
        vm.prank(u1);
        committeeContract.contribute{value: 1 ether}(id);
        vm.prank(u2);
        committeeContract.contribute{value: 1 ether}(id);

        // Before timer and not all paid -> reverts
        vm.expectRevert("Round not ready to close");
        committeeContract.closeRound(id);

        // u3 pays -> all paid! Now closeRound callable early by ANYONE
        vm.prank(u3);
        committeeContract.contribute{value: 1 ether}(id);

        vm.prank(caller);
        committeeContract.closeRound(id);

        // u1 was round 0 winner
        assertEq(committeeContract.pendingWithdrawals(u1), 3 ether);

        // Round advanced to 1, roundStart reset to current timestamp
        Committee.Committee memory c = committeeContract.getCommittee(id);
        assertEq(c.currentRound, 1);
        assertEq(c.roundStart, 2000);
        assertEq(uint8(c.status), uint8(Committee.Status.Active));
    }

    function test_QA_CloseRound_DefaulterCollateralTaken() public {
        uint256 id = committeeContract.createCommittee(3, 1 ether, 1 days);
        uint256 deposit = 2 ether;
        address u1 = makeAddr("u1");
        address u2 = makeAddr("u2");
        address u3 = makeAddr("u3");
        vm.deal(u1, 10 ether);
        vm.deal(u2, 10 ether);
        vm.deal(u3, 10 ether);

        vm.warp(1000);
        vm.prank(u1);
        committeeContract.joinCommittee{value: deposit}(id);
        vm.prank(u2);
        committeeContract.joinCommittee{value: deposit}(id);
        vm.prank(u3);
        committeeContract.joinCommittee{value: deposit}(id);

        // Round 0: u1 and u2 pay, u3 defaults
        vm.prank(u1);
        committeeContract.contribute{value: 1 ether}(id);
        vm.prank(u2);
        committeeContract.contribute{value: 1 ether}(id);

        // Timer expires
        vm.warp(1000 + 1 days);

        // Expect Defaulted event for u3
        vm.expectEmit(true, true, true, true);
        emit Defaulted(id, 0, u3, 1 ether);

        // Expect RoundClosed event
        vm.expectEmit(true, true, true, true);
        emit RoundClosed(id, 0, u1, 3 ether);

        committeeContract.closeRound(id);

        // u3 lost 1 ether of deposit
        assertEq(committeeContract.getDeposit(id, u3), 1 ether);
        // u1 gets full 3 ether pot
        assertEq(committeeContract.pendingWithdrawals(u1), 3 ether);
    }

    // -------------------------------------------------------------------------
    // 6. withdraw and reclaimDeposit Tests
    // -------------------------------------------------------------------------

    function test_QA_Withdraw_And_Reclaim() public {
        uint256 id = committeeContract.createCommittee(2, 1 ether, 1 days);
        address u1 = makeAddr("u1");
        address u2 = makeAddr("u2");
        vm.deal(u1, 10 ether);
        vm.deal(u2, 10 ether);

        vm.warp(1000);
        vm.prank(u1);
        committeeContract.joinCommittee{value: 1 ether}(id);
        vm.prank(u2);
        committeeContract.joinCommittee{value: 1 ether}(id);

        // Reclaim while Active reverts
        vm.prank(u1);
        vm.expectRevert("Committee not completed");
        committeeContract.reclaimDeposit(id);

        // Non-winner withdraw reverts
        vm.prank(u1);
        vm.expectRevert("No pending withdrawal");
        committeeContract.withdraw();

        // Round 0: both pay
        vm.prank(u1);
        committeeContract.contribute{value: 1 ether}(id);
        vm.prank(u2);
        committeeContract.contribute{value: 1 ether}(id);
        committeeContract.closeRound(id);

        // Winner u1 withdraws once
        uint256 u1BalBefore = u1.balance;
        vm.prank(u1);
        committeeContract.withdraw();
        assertEq(u1.balance - u1BalBefore, 2 ether);

        // Double withdraw reverts
        vm.prank(u1);
        vm.expectRevert("No pending withdrawal");
        committeeContract.withdraw();

        // Round 1: u1 pays, u2 defaults
        vm.prank(u1);
        committeeContract.contribute{value: 1 ether}(id);
        vm.warp(1000 + 1 days);
        committeeContract.closeRound(id);

        // Committee Completed!
        Committee.Committee memory c = committeeContract.getCommittee(id);
        assertEq(uint8(c.status), uint8(Committee.Status.Completed));

        // u1 has 1 ether deposit left, reclaims it
        uint256 u1PreReclaim = u1.balance;
        vm.prank(u1);
        committeeContract.reclaimDeposit(id);
        assertEq(u1.balance - u1PreReclaim, 1 ether);

        // u1 cannot reclaim twice
        vm.prank(u1);
        vm.expectRevert("No deposit to reclaim");
        committeeContract.reclaimDeposit(id);

        // u2 defaulted in round 1, their 1 ether deposit was seized, so remaining is 0
        vm.prank(u2);
        vm.expectRevert("No deposit to reclaim");
        committeeContract.reclaimDeposit(id);
    }

    // -------------------------------------------------------------------------
    // 7. Full Simulations (2, 3, 5 members) - Contract Balance = 0 at End
    // -------------------------------------------------------------------------

    function test_QA_Simulation_2Members_AllPaid_BalanceZero() public {
        _runFullSimulation(2, 0.5 ether, false);
    }

    function test_QA_Simulation_3Members_AllPaid_BalanceZero() public {
        _runFullSimulation(3, 1 ether, false);
    }

    function test_QA_Simulation_5Members_AllPaid_BalanceZero() public {
        _runFullSimulation(5, 0.2 ether, false);
    }

    function test_QA_Simulation_3Members_WithDefaults_BalanceZero() public {
        _runFullSimulation(3, 1 ether, true);
    }

    function test_QA_Simulation_5Members_WithDefaults_BalanceZero() public {
        _runFullSimulation(5, 0.2 ether, true);
    }

    function _runFullSimulation(uint256 n, uint256 contrib, bool withDefaults) internal {
        uint256 duration = 1 days;
        uint256 id = committeeContract.createCommittee(n, contrib, duration);
        uint256 deposit = contrib * (n - 1);

        address[] memory users = new address[](n);
        for (uint256 i = 0; i < n; i++) {
            users[i] = makeAddr(string(abi.encodePacked("sim_user_", n, "_", i)));
            vm.deal(users[i], 100 ether);
            vm.prank(users[i]);
            committeeContract.joinCommittee{value: deposit}(id);
        }

        // Run through all n rounds
        for (uint256 r = 0; r < n; r++) {
            for (uint256 i = 0; i < n; i++) {
                // If withDefaults and i == 0 and r > 0, user 0 defaults!
                if (withDefaults && i == 0 && r > 0) {
                    continue;
                }
                vm.prank(users[i]);
                committeeContract.contribute{value: contrib}(id);
            }

            vm.warp(block.timestamp + duration);
            committeeContract.closeRound(id);

            // Winner claims winnings
            address winner = users[r];
            uint256 pending = committeeContract.pendingWithdrawals(winner);
            assertGt(pending, 0);
            vm.prank(winner);
            committeeContract.withdraw();
            assertEq(committeeContract.pendingWithdrawals(winner), 0);
        }

        // Assert completed
        Committee.Committee memory c = committeeContract.getCommittee(id);
        assertEq(uint8(c.status), uint8(Committee.Status.Completed));

        // Reclaim all remaining deposits
        for (uint256 i = 0; i < n; i++) {
            uint256 dep = committeeContract.getDeposit(id, users[i]);
            if (dep > 0) {
                vm.prank(users[i]);
                committeeContract.reclaimDeposit(id);
            }
        }

        // Strict assertion: contract balance MUST be exactly zero!
        assertEq(
            address(committeeContract).balance, 0, "Contract balance must be exactly 0 after all payouts & reclaims"
        );
    }

    // -------------------------------------------------------------------------
    // 8. Chronic Defaulter Scenario
    // -------------------------------------------------------------------------

    function test_QA_ChronicDefaulter_LaterWinnersReceiveFullPot() public {
        uint256 n = 3;
        uint256 contrib = 1 ether;
        uint256 id = committeeContract.createCommittee(n, contrib, 1 days);
        uint256 deposit = contrib * (n - 1); // 2 ether

        address user0 = makeAddr("chronic_defaulter_0");
        address user1 = makeAddr("honest_user_1");
        address user2 = makeAddr("honest_user_2");
        vm.deal(user0, 10 ether);
        vm.deal(user1, 10 ether);
        vm.deal(user2, 10 ether);

        vm.prank(user0);
        committeeContract.joinCommittee{value: deposit}(id);
        vm.prank(user1);
        committeeContract.joinCommittee{value: deposit}(id);
        vm.prank(user2);
        committeeContract.joinCommittee{value: deposit}(id);

        // Round 0: Everyone pays. User 0 wins.
        vm.prank(user0);
        committeeContract.contribute{value: contrib}(id);
        vm.prank(user1);
        committeeContract.contribute{value: contrib}(id);
        vm.prank(user2);
        committeeContract.contribute{value: contrib}(id);
        committeeContract.closeRound(id);

        assertEq(committeeContract.pendingWithdrawals(user0), 3 ether);
        vm.prank(user0);
        committeeContract.withdraw();

        // Round 1: User 0 defaults! Users 1 & 2 pay.
        vm.prank(user1);
        committeeContract.contribute{value: contrib}(id);
        vm.prank(user2);
        committeeContract.contribute{value: contrib}(id);
        vm.warp(block.timestamp + 1 days);
        committeeContract.closeRound(id);

        // User 1 must receive FULL pot (3 ether)
        assertEq(committeeContract.pendingWithdrawals(user1), 3 ether);
        assertEq(committeeContract.getDeposit(id, user0), 1 ether);
        vm.prank(user1);
        committeeContract.withdraw();

        // Round 2: User 0 defaults again! Users 1 & 2 pay.
        vm.prank(user1);
        committeeContract.contribute{value: contrib}(id);
        vm.prank(user2);
        committeeContract.contribute{value: contrib}(id);
        vm.warp(block.timestamp + 1 days);
        committeeContract.closeRound(id);

        // User 2 must receive FULL pot (3 ether)
        assertEq(committeeContract.pendingWithdrawals(user2), 3 ether);
        assertEq(committeeContract.getDeposit(id, user0), 0);
        vm.prank(user2);
        committeeContract.withdraw();

        // Reclaim deposits
        vm.prank(user1);
        committeeContract.reclaimDeposit(id);
        vm.prank(user2);
        committeeContract.reclaimDeposit(id);

        // User 0 has 0 deposit left
        vm.prank(user0);
        vm.expectRevert("No deposit to reclaim");
        committeeContract.reclaimDeposit(id);

        assertEq(address(committeeContract).balance, 0);
    }

    // -------------------------------------------------------------------------
    // 9. Security & Edge Cases
    // -------------------------------------------------------------------------

    function test_QA_Security_ReentrancyOnWithdrawFails() public {
        ReentrancyAttacker attacker = new ReentrancyAttacker(committeeContract);
        address victim = makeAddr("victim");
        vm.deal(address(attacker), 10 ether);
        vm.deal(victim, 10 ether);

        uint256 id = committeeContract.createCommittee(2, 1 ether, 1 days);
        vm.prank(address(attacker));
        committeeContract.joinCommittee{value: 1 ether}(id);
        vm.prank(victim);
        committeeContract.joinCommittee{value: 1 ether}(id);

        // Round 0: both contribute
        vm.prank(address(attacker));
        committeeContract.contribute{value: 1 ether}(id);
        vm.prank(victim);
        committeeContract.contribute{value: 1 ether}(id);

        committeeContract.closeRound(id);
        // Attacker is round 0 winner
        assertEq(committeeContract.pendingWithdrawals(address(attacker)), 2 ether);

        // Attacker attempts reentrancy during withdraw
        // The nested withdraw call will revert with ReentrancyGuardReentrantCall
        // Since call{} checks success, the main withdraw reverts!
        vm.expectRevert("Transfer failed");
        attacker.attack();
    }

    function test_QA_Security_GasUsage_10Members() public {
        uint256 n = 10;
        uint256 contrib = 0.1 ether;
        uint256 id = committeeContract.createCommittee(n, contrib, 1 days);
        uint256 deposit = contrib * (n - 1);

        address[] memory gasUsers = new address[](n);
        for (uint256 i = 0; i < n; i++) {
            gasUsers[i] = makeAddr(string(abi.encodePacked("gas_user_", i)));
            vm.deal(gasUsers[i], 10 ether);
            vm.prank(gasUsers[i]);
            committeeContract.joinCommittee{value: deposit}(id);
        }

        for (uint256 i = 0; i < n; i++) {
            vm.prank(gasUsers[i]);
            committeeContract.contribute{value: contrib}(id);
        }

        uint256 gasStart = gasleft();
        committeeContract.closeRound(id);
        uint256 gasUsed = gasStart - gasleft();

        console2.log("Gas used to closeRound with 10 members:", gasUsed);
        // Must be well below block limits (< 300,000 gas)
        assertLt(gasUsed, 300_000, "closeRound gas too high for 10 members");
    }

    function test_QA_Security_LeaveCommittee_OpenOnly() public {
        uint256 id = committeeContract.createCommittee(3, 1 ether, 1 days);
        address u1 = makeAddr("leave_u1");
        address u2 = makeAddr("leave_u2");
        vm.deal(u1, 10 ether);
        vm.deal(u2, 10 ether);

        vm.prank(u1);
        committeeContract.joinCommittee{value: 2 ether}(id);
        assertEq(committeeContract.getMembers(id).length, 1);

        // Non-member leave reverts
        vm.prank(u2);
        vm.expectRevert("Not a member");
        committeeContract.leaveCommittee(id);

        // Member leaves
        uint256 balPre = u1.balance;
        vm.prank(u1);
        committeeContract.leaveCommittee(id);
        assertEq(u1.balance - balPre, 2 ether);
        assertEq(committeeContract.getMembers(id).length, 0);

        // Leaving again reverts
        vm.prank(u1);
        vm.expectRevert("Not a member");
        committeeContract.leaveCommittee(id);
    }

    // -------------------------------------------------------------------------
    // 10. Fuzz & Invariant Tests
    // -------------------------------------------------------------------------

    function testFuzz_QA_CreateAndJoin(uint8 maxMembers, uint96 contribution, uint32 duration) public {
        vm.assume(maxMembers >= 2 && maxMembers <= 20);
        vm.assume(contribution >= 0.001 ether && contribution <= 50 ether);
        vm.assume(duration >= 60 && duration <= 30 days);

        uint256 id = committeeContract.createCommittee(maxMembers, contribution, duration);
        Committee.Committee memory c = committeeContract.getCommittee(id);
        assertEq(c.depositAmount, uint256(contribution) * (uint256(maxMembers) - 1));

        address user = makeAddr("fuzz_user");
        vm.deal(user, 1000 ether);

        vm.prank(user);
        committeeContract.joinCommittee{value: c.depositAmount}(id);
        assertEq(committeeContract.getDeposit(id, user), c.depositAmount);
    }

    function testFuzz_QA_SolvencyInvariant(uint8 n, uint32 contribRaw) public {
        vm.assume(n >= 2 && n <= 6);
        uint256 contrib = bound(uint256(contribRaw), 0.01 ether, 5 ether);
        uint256 duration = 1 hours;

        uint256 id = committeeContract.createCommittee(n, contrib, duration);
        uint256 deposit = contrib * (n - 1);

        uint256 totalIn = 0;
        uint256 totalOut = 0;

        address[] memory users = new address[](n);
        for (uint256 i = 0; i < n; i++) {
            users[i] = makeAddr(string(abi.encodePacked("fuzz_solv_", i)));
            vm.deal(users[i], 1000 ether);
            vm.prank(users[i]);
            committeeContract.joinCommittee{value: deposit}(id);
            totalIn += deposit;

            // Invariant check: balance == totalIn - totalOut
            assertEq(address(committeeContract).balance, totalIn - totalOut);
        }

        // Run each round
        for (uint256 r = 0; r < n; r++) {
            for (uint256 i = 0; i < n; i++) {
                vm.prank(users[i]);
                committeeContract.contribute{value: contrib}(id);
                totalIn += contrib;
                assertEq(address(committeeContract).balance, totalIn - totalOut);
            }

            committeeContract.closeRound(id);
            address winner = users[r];
            uint256 winAmount = committeeContract.pendingWithdrawals(winner);
            vm.prank(winner);
            committeeContract.withdraw();
            totalOut += winAmount;
            assertEq(address(committeeContract).balance, totalIn - totalOut);
        }

        // Reclaim deposits
        for (uint256 i = 0; i < n; i++) {
            uint256 dep = committeeContract.getDeposit(id, users[i]);
            if (dep > 0) {
                vm.prank(users[i]);
                committeeContract.reclaimDeposit(id);
                totalOut += dep;
                assertEq(address(committeeContract).balance, totalIn - totalOut);
            }
        }

        // Final invariant: balance == 0, totalIn == totalOut
        assertEq(address(committeeContract).balance, 0);
        assertEq(totalIn, totalOut);
    }
}
