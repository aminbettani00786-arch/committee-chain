// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Committee} from "../src/Committee.sol";

contract CommitteeTest is Test {
    Committee public committeeContract;

    address public alice = address(0x1);
    address public bob = address(0x2);
    address public charlie = address(0x3);
    address public dave = address(0x4);

    uint256 public constant CONTRIBUTION = 1 ether;
    uint256 public constant DURATION = 1 days;

    function setUp() public {
        committeeContract = new Committee();
        vm.deal(alice, 100 ether);
        vm.deal(bob, 100 ether);
        vm.deal(charlie, 100 ether);
        vm.deal(dave, 100 ether);
    }

    function test_CreateCommittee() public {
        // maxMembers = 3 -> depositAmount = 1 ether * (3 - 1) = 2 ether
        uint256 id = committeeContract.createCommittee(3, CONTRIBUTION, DURATION);
        assertEq(id, 0);
        assertEq(committeeContract.committeeCount(), 1);

        Committee.Committee memory c = committeeContract.getCommittee(id);
        assertEq(c.creator, address(this));
        assertEq(c.contributionAmount, CONTRIBUTION);
        assertEq(c.depositAmount, CONTRIBUTION * 2);
        assertEq(c.maxMembers, 3);
        assertEq(c.roundDuration, DURATION);
        assertEq(c.currentRound, 0);
        assertEq(c.roundStart, 0);
        assertEq(uint8(c.status), uint8(Committee.Status.Open));
        assertEq(c.members.length, 0);
    }

    function test_CreateCommittee_InvalidParamsReverts() public {
        vm.expectRevert("Max members must be at least 2");
        committeeContract.createCommittee(1, CONTRIBUTION, DURATION);

        vm.expectRevert("Contribution must be > 0");
        committeeContract.createCommittee(2, 0, DURATION);

        vm.expectRevert("Round duration must be > 0");
        committeeContract.createCommittee(2, CONTRIBUTION, 0);
    }

    function test_JoinCommittee() public {
        // maxMembers = 3, deposit = 2 ether
        uint256 id = committeeContract.createCommittee(3, CONTRIBUTION, DURATION);
        uint256 expectedDeposit = CONTRIBUTION * 2;

        vm.prank(alice);
        committeeContract.joinCommittee{value: expectedDeposit}(id);
        assertEq(committeeContract.getDeposit(id, alice), expectedDeposit);

        address[] memory members = committeeContract.getMembers(id);
        assertEq(members.length, 1);
        assertEq(members[0], alice);

        // Cannot duplicate join
        vm.prank(alice);
        vm.expectRevert("Already a member");
        committeeContract.joinCommittee{value: expectedDeposit}(id);

        // Wrong deposit amount
        vm.prank(bob);
        vm.expectRevert("Incorrect deposit amount");
        committeeContract.joinCommittee{value: 1 ether}(id);

        // Bob joins with correct deposit
        vm.prank(bob);
        committeeContract.joinCommittee{value: expectedDeposit}(id);

        // Still open
        Committee.Committee memory c = committeeContract.getCommittee(id);
        assertEq(uint8(c.status), uint8(Committee.Status.Open));

        // Charlie joins -> full (3/3) -> Active
        vm.warp(1000);
        vm.prank(charlie);
        committeeContract.joinCommittee{value: expectedDeposit}(id);

        c = committeeContract.getCommittee(id);
        assertEq(uint8(c.status), uint8(Committee.Status.Active));
        assertEq(c.roundStart, 1000);
        assertEq(c.members.length, 3);

        // Further join fails because status is Active
        vm.prank(dave);
        vm.expectRevert("Committee not open");
        committeeContract.joinCommittee{value: expectedDeposit}(id);
    }

    function test_LeaveCommittee_RefundsWhileOpen_FailsWhenActive() public {
        uint256 id = committeeContract.createCommittee(3, CONTRIBUTION, DURATION);
        uint256 deposit = CONTRIBUTION * 2;

        // Alice joins
        vm.prank(alice);
        committeeContract.joinCommittee{value: deposit}(id);
        assertEq(committeeContract.getDeposit(id, alice), deposit);

        uint256 alicePreLeave = alice.balance;

        // Alice leaves while Open
        vm.prank(alice);
        committeeContract.leaveCommittee(id);

        // Alice is refunded deposit
        assertEq(alice.balance - alicePreLeave, deposit);
        assertEq(committeeContract.getDeposit(id, alice), 0);
        assertEq(committeeContract.getMembers(id).length, 0);

        // Bob and Charlie and Dave join to make it Active
        vm.prank(bob);
        committeeContract.joinCommittee{value: deposit}(id);
        vm.prank(charlie);
        committeeContract.joinCommittee{value: deposit}(id);
        vm.prank(dave);
        committeeContract.joinCommittee{value: deposit}(id);

        // Now committee is Active
        Committee.Committee memory c = committeeContract.getCommittee(id);
        assertEq(uint8(c.status), uint8(Committee.Status.Active));

        // Bob attempts to leave while Active -> fails
        vm.prank(bob);
        vm.expectRevert("Committee not open");
        committeeContract.leaveCommittee(id);
    }

    function test_NonMemberCannotLeave() public {
        uint256 id = committeeContract.createCommittee(3, CONTRIBUTION, DURATION);
        uint256 deposit = CONTRIBUTION * 2;

        vm.prank(alice);
        committeeContract.joinCommittee{value: deposit}(id);

        // Bob is not a member and tries to leave -> fails
        vm.prank(bob);
        vm.expectRevert("Not a member");
        committeeContract.leaveCommittee(id);
    }

    function test_EarlyWinnerStopsPaying_DepositCoversDefaults() public {
        // 3-member committee: Alice (0), Bob (1), Charlie (2)
        // deposit = 1 ether * (3 - 1) = 2 ether
        uint256 id = committeeContract.createCommittee(3, CONTRIBUTION, DURATION);
        uint256 deposit = CONTRIBUTION * 2;

        vm.warp(1000);
        vm.prank(alice);
        committeeContract.joinCommittee{value: deposit}(id);
        vm.prank(bob);
        committeeContract.joinCommittee{value: deposit}(id);
        vm.prank(charlie);
        committeeContract.joinCommittee{value: deposit}(id);

        // --- ROUND 0 ---
        // Member 0 (Alice), Member 1 (Bob), Member 2 (Charlie) all pay
        vm.prank(alice);
        committeeContract.contribute{value: CONTRIBUTION}(id);
        vm.prank(bob);
        committeeContract.contribute{value: CONTRIBUTION}(id);
        vm.prank(charlie);
        committeeContract.contribute{value: CONTRIBUTION}(id);

        // Close round 0: Member 0 (Alice) wins full pot
        committeeContract.closeRound(id);
        assertEq(committeeContract.pendingWithdrawals(alice), 3 ether);
        assertEq(committeeContract.getDeposit(id, alice), 2 ether);

        // --- ROUND 1 ---
        // Alice (member 0) stops paying and defaults!
        // Bob and Charlie both pay 1 ether
        vm.prank(bob);
        committeeContract.contribute{value: CONTRIBUTION}(id);
        vm.prank(charlie);
        committeeContract.contribute{value: CONTRIBUTION}(id);

        // Round time ends
        vm.warp(1000 + DURATION);

        // Close round 1:
        // Alice defaults: 1 ether taken from her deposit (remaining: 1 ether)
        // Pot: 1 ether (Alice deposit) + 1 ether (Bob) + 1 ether (Charlie) = 3 ether
        committeeContract.closeRound(id);
        assertEq(committeeContract.pendingWithdrawals(bob), 3 ether); // Bob receives full pot!
        assertEq(committeeContract.getDeposit(id, alice), 1 ether);

        // --- ROUND 2 ---
        // Alice (member 0) defaults again!
        // Bob and Charlie both pay 1 ether
        vm.prank(bob);
        committeeContract.contribute{value: CONTRIBUTION}(id);
        vm.prank(charlie);
        committeeContract.contribute{value: CONTRIBUTION}(id);

        // Round time ends
        vm.warp(1000 + 2 * DURATION);

        // Close round 2:
        // Alice defaults again: 1 ether taken from remaining deposit (remaining: 0)
        // Pot: 1 ether (Alice deposit) + 1 ether (Bob) + 1 ether (Charlie) = 3 ether
        committeeContract.closeRound(id);
        assertEq(committeeContract.pendingWithdrawals(charlie), 3 ether); // Charlie receives full pot!
        assertEq(committeeContract.getDeposit(id, alice), 0); // Alice deposit fully consumed

        // Committee is now Completed
        Committee.Committee memory c = committeeContract.getCommittee(id);
        assertEq(uint8(c.status), uint8(Committee.Status.Completed));

        // Both Bob and Charlie still have their full 2 ether deposits intact
        assertEq(committeeContract.getDeposit(id, bob), 2 ether);
        assertEq(committeeContract.getDeposit(id, charlie), 2 ether);
    }

    function test_CloseRoundTwiceInSameRoundStateReverts() public {
        uint256 id = committeeContract.createCommittee(3, CONTRIBUTION, DURATION);
        uint256 deposit = CONTRIBUTION * 2;

        vm.prank(alice);
        committeeContract.joinCommittee{value: deposit}(id);
        vm.prank(bob);
        committeeContract.joinCommittee{value: deposit}(id);
        vm.prank(charlie);
        committeeContract.joinCommittee{value: deposit}(id);

        // Round 0: All pay
        vm.prank(alice);
        committeeContract.contribute{value: CONTRIBUTION}(id);
        vm.prank(bob);
        committeeContract.contribute{value: CONTRIBUTION}(id);
        vm.prank(charlie);
        committeeContract.contribute{value: CONTRIBUTION}(id);

        // Close round 0
        committeeContract.closeRound(id);

        // Calling closeRound again immediately in the same round state (Round 1 started, time not ended, nobody paid) reverts
        vm.expectRevert("Round not ready to close");
        committeeContract.closeRound(id);
    }

    function test_ReclaimDepositWorksAfterCompleted() public {
        // 2-member committee: Alice and Bob
        // deposit = 1 ether * (2 - 1) = 1 ether
        uint256 id = committeeContract.createCommittee(2, CONTRIBUTION, DURATION);
        uint256 deposit = 1 ether;

        vm.prank(alice);
        committeeContract.joinCommittee{value: deposit}(id);
        vm.prank(bob);
        committeeContract.joinCommittee{value: deposit}(id);

        // Cannot reclaim while Active
        vm.prank(alice);
        vm.expectRevert("Committee not completed");
        committeeContract.reclaimDeposit(id);

        // Round 0: Both pay
        vm.prank(alice);
        committeeContract.contribute{value: CONTRIBUTION}(id);
        vm.prank(bob);
        committeeContract.contribute{value: CONTRIBUTION}(id);
        committeeContract.closeRound(id);

        // Round 1: Alice pays, Bob defaults
        vm.prank(alice);
        committeeContract.contribute{value: CONTRIBUTION}(id);

        vm.warp(block.timestamp + DURATION);
        committeeContract.closeRound(id);

        // Committee is now Completed
        Committee.Committee memory c = committeeContract.getCommittee(id);
        assertEq(uint8(c.status), uint8(Committee.Status.Completed));

        // Alice deposit is intact (1 ether), reclaims successfully
        uint256 alicePreReclaim = alice.balance;
        vm.prank(alice);
        committeeContract.reclaimDeposit(id);
        assertEq(alice.balance - alicePreReclaim, 1 ether);
        assertEq(committeeContract.getDeposit(id, alice), 0);

        // Second reclaim by Alice reverts
        vm.prank(alice);
        vm.expectRevert("No deposit to reclaim");
        committeeContract.reclaimDeposit(id);

        // Bob defaulted so his deposit was deducted to 0, cannot reclaim
        vm.prank(bob);
        vm.expectRevert("No deposit to reclaim");
        committeeContract.reclaimDeposit(id);
    }

    function test_ContributeAndCloseRound_AllPaid() public {
        uint256 id = committeeContract.createCommittee(3, CONTRIBUTION, DURATION);
        uint256 deposit = CONTRIBUTION * 2;

        vm.prank(alice);
        committeeContract.joinCommittee{value: deposit}(id);
        vm.prank(bob);
        committeeContract.joinCommittee{value: deposit}(id);
        vm.prank(charlie);
        committeeContract.joinCommittee{value: deposit}(id);

        // Round 0
        vm.prank(alice);
        committeeContract.contribute{value: CONTRIBUTION}(id);
        assertTrue(committeeContract.hasPaid(id, 0, alice));

        // Alice cannot contribute twice in same round
        vm.prank(alice);
        vm.expectRevert("Already contributed for round");
        committeeContract.contribute{value: CONTRIBUTION}(id);

        vm.prank(bob);
        committeeContract.contribute{value: CONTRIBUTION}(id);

        // Cannot close round yet (not all paid, duration not elapsed)
        vm.expectRevert("Round not ready to close");
        committeeContract.closeRound(id);

        vm.prank(charlie);
        committeeContract.contribute{value: CONTRIBUTION}(id);

        // All 3 have paid! Anyone can close round even before duration
        committeeContract.closeRound(id);

        // Winner of round 0 is alice (members[0])
        assertEq(committeeContract.pendingWithdrawals(alice), 3 ether);
        assertEq(committeeContract.pendingWithdrawals(bob), 0);
        assertEq(committeeContract.pendingWithdrawals(charlie), 0);

        // Next round started
        Committee.Committee memory c = committeeContract.getCommittee(id);
        assertEq(c.currentRound, 1);
        assertEq(uint8(c.status), uint8(Committee.Status.Active));
    }
}
