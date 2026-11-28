// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title Committee - Rotating Savings and Credit Association (ROSCA)
/// @notice Manages rotating savings groups where members contribute a fixed amount each round
/// and one member receives the pot per round based on their join order.
contract Committee is ReentrancyGuard {
    /// @notice State representing the current lifecycle phase of a committee.
    enum Status {
        Open,
        Active,
        Completed
    }

    /// @notice Data structure holding all configuration and state for a committee.
    struct Committee {
        address creator;
        uint256 contributionAmount;
        uint256 depositAmount;
        uint256 maxMembers;
        uint256 roundDuration;
        uint256 currentRound;
        uint256 roundStart;
        Status status;
        address[] members;
    }

    /// @notice Total number of committees created.
    uint256 public committeeCount;

    /// @notice Internal mapping of committee ID to committee details.
    mapping(uint256 => Committee) private _committees;

    /// @notice Mapping of committee ID => member address => remaining deposit balance.
    mapping(uint256 => mapping(address => uint256)) private _deposits;

    /// @notice Mapping of committee ID => member address => membership status.
    mapping(uint256 => mapping(address => bool)) private _isMember;

    /// @notice Mapping of committee ID => round number => member address => payment status.
    mapping(uint256 => mapping(uint256 => mapping(address => bool))) private _hasPaid;

    /// @notice Mapping of committee ID => round number => number of members who paid.
    mapping(uint256 => mapping(uint256 => uint256)) private _paidCount;

    /// @notice Pending withdrawal balances available for claim by addresses.
    mapping(address => uint256) public pendingWithdrawals;

    // -------------------------------------------------------------------------
    // Events
    // -------------------------------------------------------------------------

    /// @notice Emitted when a new committee is created.
    event CommitteeCreated(
        uint256 indexed id,
        address indexed creator,
        uint256 maxMembers,
        uint256 contributionAmount,
        uint256 roundDuration
    );

    /// @notice Emitted when a member joins a committee.
    event MemberJoined(uint256 indexed id, address indexed member);

    /// @notice Emitted when a member leaves an open committee.
    event MemberLeft(uint256 indexed id, address indexed member);

    /// @notice Emitted when a member pays their contribution for a round.
    event Contributed(uint256 indexed id, uint256 indexed round, address indexed member, uint256 amount);

    /// @notice Emitted when a member defaults in a round and their deposit is deducted.
    event Defaulted(uint256 indexed id, uint256 indexed round, address indexed member, uint256 amount);

    /// @notice Emitted when a round is closed and the pot is credited to the winner.
    event RoundClosed(uint256 indexed id, uint256 indexed round, address indexed winner, uint256 amount);

    /// @notice Emitted when a user withdraws their pending balance.
    event Withdrawn(address indexed member, uint256 amount);

    /// @notice Emitted when a member reclaims their remaining deposit after completion.
    event DepositReclaimed(uint256 indexed id, address indexed member, uint256 amount);

    // -------------------------------------------------------------------------
    // External Functions
    // -------------------------------------------------------------------------

    /// @notice Creates a new committee.
    /// @dev The deposit covers the remaining rounds (contributionAmount * (maxMembers - 1)) so an early winner who stops paying loses enough collateral.
    /// @param maxMembers Maximum number of members allowed in the committee (must be >= 2).
    /// @param contributionAmount Fixed amount each member must pay per round.
    /// @param roundDuration Duration of each round in seconds.
    /// @return id The unique identifier of the newly created committee.
    function createCommittee(
        uint256 maxMembers,
        uint256 contributionAmount,
        uint256 roundDuration
    ) external returns (uint256 id) {
        require(maxMembers >= 2, "Max members must be at least 2");
        require(contributionAmount > 0, "Contribution must be > 0");
        require(roundDuration > 0, "Round duration must be > 0");

        id = committeeCount++;
        Committee storage c = _committees[id];
        c.creator = msg.sender;
        c.contributionAmount = contributionAmount;
        c.depositAmount = contributionAmount * (maxMembers - 1);
        c.maxMembers = maxMembers;
        c.roundDuration = roundDuration;
        c.currentRound = 0;
        c.roundStart = 0;
        c.status = Status.Open;

        emit CommitteeCreated(id, msg.sender, maxMembers, contributionAmount, roundDuration);
    }

    /// @notice Joins an open committee by paying the required security deposit.
    /// @param id The committee ID to join.
    function joinCommittee(uint256 id) external payable {
        require(id < committeeCount, "Invalid committee id");
        Committee storage c = _committees[id];
        require(c.status == Status.Open, "Committee not open");
        require(msg.value == c.depositAmount, "Incorrect deposit amount");
        require(!_isMember[id][msg.sender], "Already a member");

        _isMember[id][msg.sender] = true;
        _deposits[id][msg.sender] = msg.value;
        c.members.push(msg.sender);

        emit MemberJoined(id, msg.sender);

        if (c.members.length == c.maxMembers) {
            c.status = Status.Active;
            c.roundStart = block.timestamp;
        }
    }

    /// @notice Allows a member to leave an open committee and receive their deposit back.
    /// @param id The committee ID to leave.
    function leaveCommittee(uint256 id) external nonReentrant {
        require(id < committeeCount, "Invalid committee id");
        Committee storage c = _committees[id];
        require(c.status == Status.Open, "Committee not open");
        require(_isMember[id][msg.sender], "Not a member");

        uint256 amount = _deposits[id][msg.sender];
        _deposits[id][msg.sender] = 0;

        uint256 len = c.members.length;
        for (uint256 i = 0; i < len; i++) {
            if (c.members[i] == msg.sender) {
                c.members[i] = c.members[len - 1];
                c.members.pop();
                break;
            }
        }

        _isMember[id][msg.sender] = false;

        emit MemberLeft(id, msg.sender);

        (bool success, ) = msg.sender.call{value: amount}("");
        require(success, "Transfer failed");
    }

    /// @notice Contributes the round's fixed payment amount.
    /// @param id The committee ID.
    function contribute(uint256 id) external payable {
        require(id < committeeCount, "Invalid committee id");
        Committee storage c = _committees[id];
        require(c.status == Status.Active, "Committee not active");
        require(block.timestamp < c.roundStart + c.roundDuration, "Round time ended");
        require(_isMember[id][msg.sender], "Not a member");

        uint256 round = c.currentRound;
        require(!_hasPaid[id][round][msg.sender], "Already contributed for round");
        require(msg.value == c.contributionAmount, "Incorrect contribution amount");

        _hasPaid[id][round][msg.sender] = true;
        _paidCount[id][round]++;

        emit Contributed(id, round, msg.sender, msg.value);
    }

    /// @notice Closes the current round, collects defaults from deposits if needed, and credits the winner.
    /// @dev Can be called by anyone once the round time expires or all members have paid.
    /// @param id The committee ID.
    function closeRound(uint256 id) external {
        require(id < committeeCount, "Invalid committee id");
        Committee storage c = _committees[id];
        require(c.status == Status.Active, "Committee not active");

        uint256 round = c.currentRound;
        bool timeEnded = block.timestamp >= c.roundStart + c.roundDuration;
        bool allPaid = _paidCount[id][round] == c.members.length;
        require(timeEnded || allPaid, "Round not ready to close");

        uint256 pot = 0;
        uint256 membersLen = c.members.length;
        for (uint256 i = 0; i < membersLen; i++) {
            address member = c.members[i];
            if (_hasPaid[id][round][member]) {
                pot += c.contributionAmount;
            } else {
                uint256 memberDeposit = _deposits[id][member];
                uint256 taken = memberDeposit >= c.contributionAmount ? c.contributionAmount : memberDeposit;
                if (taken > 0) {
                    _deposits[id][member] = memberDeposit - taken;
                }
                pot += taken;
                emit Defaulted(id, round, member, taken);
            }
        }

        address winner = c.members[round];
        pendingWithdrawals[winner] += pot;

        emit RoundClosed(id, round, winner, pot);

        if (round + 1 < c.maxMembers) {
            c.currentRound = round + 1;
            c.roundStart = block.timestamp;
        } else {
            c.status = Status.Completed;
        }
    }

    /// @notice Withdraws all accumulated pending payments for the caller.
    function withdraw() external nonReentrant {
        uint256 amount = pendingWithdrawals[msg.sender];
        require(amount > 0, "No pending withdrawal");

        pendingWithdrawals[msg.sender] = 0;
        emit Withdrawn(msg.sender, amount);

        (bool success, ) = msg.sender.call{value: amount}("");
        require(success, "Transfer failed");
    }

    /// @notice Reclaims any remaining deposit after the committee has completed all rounds.
    /// @param id The committee ID.
    function reclaimDeposit(uint256 id) external nonReentrant {
        require(id < committeeCount, "Invalid committee id");
        Committee storage c = _committees[id];
        require(c.status == Status.Completed, "Committee not completed");

        uint256 amount = _deposits[id][msg.sender];
        require(amount > 0, "No deposit to reclaim");

        _deposits[id][msg.sender] = 0;
        emit DepositReclaimed(id, msg.sender, amount);

        (bool success, ) = msg.sender.call{value: amount}("");
        require(success, "Transfer failed");
    }

    // -------------------------------------------------------------------------
    // View Functions
    // -------------------------------------------------------------------------

    /// @notice Returns the full committee details.
    /// @param id The committee ID.
    /// @return The Committee struct.
    function getCommittee(uint256 id) external view returns (Committee memory) {
        require(id < committeeCount, "Invalid committee id");
        return _committees[id];
    }

    /// @notice Returns the list of member addresses in join order.
    /// @param id The committee ID.
    /// @return Array of member addresses.
    function getMembers(uint256 id) external view returns (address[] memory) {
        require(id < committeeCount, "Invalid committee id");
        return _committees[id].members;
    }

    /// @notice Checks if a member has paid for a specific round.
    /// @param id The committee ID.
    /// @param round The round index.
    /// @param member The member address.
    /// @return True if the member has contributed for that round.
    function hasPaid(uint256 id, uint256 round, address member) external view returns (bool) {
        return _hasPaid[id][round][member];
    }

    /// @notice Returns the remaining deposit for a member in a committee.
    /// @param id The committee ID.
    /// @param member The member address.
    /// @return The remaining deposit amount.
    function getDeposit(uint256 id, address member) external view returns (uint256) {
        return _deposits[id][member];
    }
}
