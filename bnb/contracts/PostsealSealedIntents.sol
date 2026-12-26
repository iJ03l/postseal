// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, ebool, euint8, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {ZamaBscConfig} from "./ZamaBscConfig.sol";
import {Groth16ClaimVerifier} from "./Groth16ClaimVerifier.sol";

/**
 * @title PostsealSealedIntents
 * @notice Solves the "Glass Door" privacy threat on DeFi & cross-chain intents:
 *         1. Encrypted Intent Escrow: Users lock ERC-7984 confidential tokens (`euint64`)
 *            with an encrypted reserve price (`minAmountOut`) and a Postseal v0.1 salted
 *            email/identity commitment. Zero plaintext amounts or emails hit the chain.
 *         2. Blind Homomorphic Solver Auction: Registered solvers submit FHE-encrypted quotes
 *            without seeing the user's size, reserve price, or competing quotes.
 *         3. Branchless Atomic Settlement: In a single transaction, the contract homomorphically
 *            selects the highest quote >= minAmountOut and executes indistinguishable encrypted
 *            ERC-7984 transfers across all participating solvers (winner settles real amount,
 *            losers settle encrypted 0; if reserve is unmet, sender is refunded encrypted amountIn).
 *         4. Private Claim + NEAR Confidential Intents Rail: Recipient claims their encrypted
 *            ERC-7984 payout via Postseal Groth16 proof (or commitment proof on testnet) and can
 *            optionally route cross-chain via NEAR Confidential Intents without entry/exit leaks.
 */
contract PostsealSealedIntents is ZamaBscConfig {
    uint8 public constant MAX_QUOTES_PER_INTENT = 4;

    enum IntentStatus {
        Open,
        Settled,
        Claimed,
        Refunded
    }

    struct SealedIntent {
        address sender;
        IERC7984 tokenIn;
        IERC7984 tokenOut;
        euint64 amountIn;
        euint64 minAmountOut;
        euint64 settledAmountOut;
        bytes32 recipientCommitment;
        uint64 bidDeadline;
        uint64 claimExpiry;
        IntentStatus status;
        string nearConfidentialRoute;
        address[] solvers;
    }

    bytes32 public constant ATTEST_TYPEHASH = keccak256("postseal-bsc-attest-v1");

    Groth16ClaimVerifier public immutable verifier;
    address public attesterAdmin;
    address public trustedAttester;
    uint256 public nextIntentId = 1;

    mapping(address => bool) public registeredSolvers;
    mapping(uint256 => SealedIntent) internal _intents;
    mapping(uint256 => mapping(address => bool)) public hasQuoted;
    mapping(uint256 => mapping(address => euint64)) internal _quotes;
    mapping(bytes32 => bool) public usedNullifiers;

    event TrustedAttesterUpdated(address indexed previousAttester, address indexed newAttester);
    event SolverRegistered(address indexed solver);
    event SolverUnregistered(address indexed solver);
    event SealedIntentCreated(
        uint256 indexed intentId,
        address indexed sender,
        address indexed tokenIn,
        address tokenOut,
        bytes32 recipientCommitment,
        uint64 bidDeadline,
        uint64 claimExpiry,
        string nearConfidentialRoute
    );
    event SealedQuoteSubmitted(uint256 indexed intentId, address indexed solver);
    event SealedIntentSettled(
        uint256 indexed intentId,
        uint256 participatingSolvers,
        string nearConfidentialRoute
    );
    event SealedIntentClaimed(
        uint256 indexed intentId,
        address indexed payoutAddress,
        bytes32 indexed payoutNonce,
        bool verifiedWithGroth16
    );
    event SealedIntentRefunded(uint256 indexed intentId, address indexed sender);

    error NotAttesterAdmin();
    error NotRegisteredSolver();
    error InvalidDeadlines();
    error InvalidTokens();
    error InvalidCommitment();
    error IntentNotFound();
    error IntentNotOpen();
    error IntentNotSettled();
    error BiddingClosed();
    error BiddingStillOpen();
    error AlreadyQuoted();
    error TooManyQuotes();
    error NoQuotesSubmitted();
    error ClaimExpired();
    error NotExpiredYet();
    error OnlySender();
    error InvalidClaimProof();
    error NullifierAlreadyUsed();

    constructor(address verifierAddress, address initialAttester) {
        verifier = Groth16ClaimVerifier(verifierAddress);
        attesterAdmin = msg.sender;
        trustedAttester = initialAttester;
        emit TrustedAttesterUpdated(address(0), initialAttester);
    }

    function setTrustedAttester(address newAttester) external {
        if (msg.sender != attesterAdmin) revert NotAttesterAdmin();
        emit TrustedAttesterUpdated(trustedAttester, newAttester);
        trustedAttester = newAttester;
    }

    // -------------------------------------------------------------------------
    // Solver Registry
    // -------------------------------------------------------------------------

    function registerSolver() external {
        registeredSolvers[msg.sender] = true;
        emit SolverRegistered(msg.sender);
    }

    function unregisterSolver() external {
        registeredSolvers[msg.sender] = false;
        emit SolverUnregistered(msg.sender);
    }

    // -------------------------------------------------------------------------
    // 1. Create Sealed Intent (Encrypted Amount + Encrypted MinOut + Commitment)
    // -------------------------------------------------------------------------

    function createSealedIntent(
        address tokenInAddr,
        address tokenOutAddr,
        externalEuint64 encAmountIn,
        externalEuint64 encMinAmountOut,
        bytes calldata inputProof,
        bytes32 recipientCommitment,
        uint64 bidDeadline,
        uint64 claimExpiry,
        string calldata nearConfidentialRoute
    ) external returns (uint256 intentId) {
        if (tokenInAddr == address(0) || tokenOutAddr == address(0) || tokenInAddr == tokenOutAddr) {
            revert InvalidTokens();
        }
        if (recipientCommitment == bytes32(0)) revert InvalidCommitment();
        if (bidDeadline <= block.timestamp || claimExpiry <= bidDeadline) {
            revert InvalidDeadlines();
        }

        euint64 amountIn = FHE.fromExternal(encAmountIn, inputProof);
        euint64 minAmountOut = FHE.fromExternal(encMinAmountOut, inputProof);

        IERC7984 tokenIn = IERC7984(tokenInAddr);
        FHE.allowThis(amountIn);
        FHE.allowThis(minAmountOut);
        FHE.allow(amountIn, msg.sender);
        FHE.allow(minAmountOut, msg.sender);

        // Pull encrypted input tokens from sender into escrow (sender must have setOperator)
        FHE.allowTransient(amountIn, tokenInAddr);
        euint64 transferredIn = tokenIn.confidentialTransferFrom(
            msg.sender,
            address(this),
            amountIn
        );
        FHE.allowThis(transferredIn);
        FHE.allow(transferredIn, msg.sender);

        intentId = nextIntentId++;
        SealedIntent storage intent = _intents[intentId];
        intent.sender = msg.sender;
        intent.tokenIn = tokenIn;
        intent.tokenOut = IERC7984(tokenOutAddr);
        intent.amountIn = transferredIn;
        intent.minAmountOut = minAmountOut;
        intent.recipientCommitment = recipientCommitment;
        intent.bidDeadline = bidDeadline;
        intent.claimExpiry = claimExpiry;
        intent.status = IntentStatus.Open;
        intent.nearConfidentialRoute = nearConfidentialRoute;

        emit SealedIntentCreated(
            intentId,
            msg.sender,
            tokenInAddr,
            tokenOutAddr,
            recipientCommitment,
            bidDeadline,
            claimExpiry,
            nearConfidentialRoute
        );
    }

    // -------------------------------------------------------------------------
    // 2. Blind Solver Bidding (Encrypted Quotes — Zero RFQ Leakage)
    // -------------------------------------------------------------------------

    function submitSealedQuote(
        uint256 intentId,
        externalEuint64 encQuoteOut,
        bytes calldata inputProof
    ) external {
        if (!registeredSolvers[msg.sender]) revert NotRegisteredSolver();
        SealedIntent storage intent = _intents[intentId];
        if (intent.sender == address(0)) revert IntentNotFound();
        if (intent.status != IntentStatus.Open) revert IntentNotOpen();
        if (block.timestamp > intent.bidDeadline) revert BiddingClosed();
        if (hasQuoted[intentId][msg.sender]) revert AlreadyQuoted();
        if (intent.solvers.length >= MAX_QUOTES_PER_INTENT) revert TooManyQuotes();

        euint64 quoteOut = FHE.fromExternal(encQuoteOut, inputProof);
        FHE.allowThis(quoteOut);
        FHE.allow(quoteOut, msg.sender);

        hasQuoted[intentId][msg.sender] = true;
        _quotes[intentId][msg.sender] = quoteOut;
        intent.solvers.push(msg.sender);

        emit SealedQuoteSubmitted(intentId, msg.sender);
    }

    // -------------------------------------------------------------------------
    // 3. Branchless Homomorphic Settlement (Single-Tx Atomic FHE Auction)
    // -------------------------------------------------------------------------

    /**
     * @notice Homomorphically compares all encrypted solver quotes against each other and
     *         against the sender's encrypted `minAmountOut`. Executes indistinguishable
     *         encrypted ERC-7984 transfers for every participating solver so neither the
     *         winning amount, losing quotes, reserve price, nor winning solver identity leaks.
     */
    function settleIntent(uint256 intentId) external {
        SealedIntent storage intent = _intents[intentId];
        if (intent.sender == address(0)) revert IntentNotFound();
        if (intent.status != IntentStatus.Open) revert IntentNotOpen();
        if (block.timestamp < intent.bidDeadline) revert BiddingStillOpen();

        uint256 n = intent.solvers.length;
        if (n == 0) revert NoQuotesSubmitted();

        euint64 zero = FHE.asEuint64(0);
        euint64 bestQuote = zero;
        euint8 bestIdx = FHE.asEuint8(255);

        // Homomorphically find highest quote without revealing any bid
        for (uint8 i = 0; i < n; i++) {
            address solver = intent.solvers[i];
            euint64 q = _quotes[intentId][solver];
            ebool isBetter = FHE.gt(q, bestQuote);
            bestQuote = FHE.select(isBetter, q, bestQuote);
            bestIdx = FHE.select(isBetter, FHE.asEuint8(i), bestIdx);
        }

        // Check whether bestQuote satisfies the sender's hidden reserve price
        ebool meetsReserve = FHE.ge(bestQuote, intent.minAmountOut);

        address tokenInAddr = address(intent.tokenIn);
        address tokenOutAddr = address(intent.tokenOut);
        euint64 totalOutReceived = zero;
        ebool anyFilled = FHE.asEbool(false);

        // Branchless settlement across all participating solvers:
        // - Winning solver (if reserve met & positive quote): pulls quote[i] of tokenOut
        // - Only if solver actually transferred full quote[i] (pulled == q) does solver receive amountIn
        // - All other solvers (or underfunded cheating solvers): settle encrypted 0
        for (uint8 i = 0; i < n; i++) {
            address solver = intent.solvers[i];
            euint64 q = _quotes[intentId][solver];
            ebool isWinner = FHE.and(
                FHE.and(meetsReserve, FHE.gt(q, zero)),
                FHE.eq(bestIdx, FHE.asEuint8(i))
            );

            euint64 solverOutPull = FHE.select(isWinner, q, zero);

            FHE.allowTransient(solverOutPull, tokenOutAddr);
            euint64 pulled = intent.tokenOut.confidentialTransferFrom(
                solver,
                address(this),
                solverOutPull
            );
            ebool fullFill = FHE.and(isWinner, FHE.eq(pulled, q));
            anyFilled = FHE.or(anyFilled, fullFill);
            totalOutReceived = FHE.add(totalOutReceived, pulled);

            euint64 solverInPay = FHE.select(fullFill, intent.amountIn, zero);
            FHE.allowTransient(solverInPay, tokenInAddr);
            intent.tokenIn.confidentialTransfer(solver, solverInPay);
        }

        // If reserve was unmet OR winning solver lacked liquidity, refund encrypted amountIn to sender
        euint64 senderRefund = FHE.select(anyFilled, zero, intent.amountIn);
        FHE.allowTransient(senderRefund, tokenInAddr);
        intent.tokenIn.confidentialTransfer(intent.sender, senderRefund);

        FHE.allowThis(totalOutReceived);
        FHE.allow(totalOutReceived, intent.sender);
        intent.settledAmountOut = totalOutReceived;
        intent.status = IntentStatus.Settled;

        emit SealedIntentSettled(intentId, n, intent.nearConfidentialRoute);
    }

    // -------------------------------------------------------------------------
    // 4A. Private Claim via Postseal v0.1 Salted Commitment (Instant Testnet Demo)
    // -------------------------------------------------------------------------

    function claimWithCommitment(
        uint256 intentId,
        bytes32 salt,
        bytes calldata normalizedEmail,
        address payoutAddress
    ) external {
        SealedIntent storage intent = _intents[intentId];
        if (intent.sender == address(0)) revert IntentNotFound();
        if (intent.status != IntentStatus.Settled) revert IntentNotSettled();
        if (block.timestamp > intent.claimExpiry) revert ClaimExpired();

        bytes32 computed = verifier.computeEmailCommitment(salt, normalizedEmail);
        if (computed != intent.recipientCommitment) revert InvalidClaimProof();

        _completeClaim(intentId, intent, payoutAddress, false);
    }

    // -------------------------------------------------------------------------
    // 4B. Private Claim via Native BN254 Groth16 Proof (Zero-Knowledge Email Claim)
    // -------------------------------------------------------------------------

    /**
     * @notice Claims settled encrypted tokens using a BN254 Groth16 ZK proof verified
     *         on-chain via BSC native precompiles (0x06-0x08).
     *         Expected publicInputs layout:
     *         [0] commitmentHigh (uint128), [1] commitmentLow (uint128),
     *         [2] payoutNonceHigh (uint128), [3] payoutNonceLow (uint128)
     */
    function claimWithGroth16Proof(
        uint256 intentId,
        Groth16ClaimVerifier.Groth16Proof calldata proof,
        uint256[] calldata publicInputs,
        address payoutAddress
    ) external {
        SealedIntent storage intent = _intents[intentId];
        if (intent.sender == address(0)) revert IntentNotFound();
        if (intent.status != IntentStatus.Settled) revert IntentNotSettled();
        if (block.timestamp > intent.claimExpiry) revert ClaimExpired();

        if (publicInputs.length < 4) revert InvalidClaimProof();

        bytes32 proofCommitment = bytes32((publicInputs[0] << 128) | publicInputs[1]);
        if (proofCommitment != intent.recipientCommitment) revert InvalidClaimProof();

        bytes32 expectedNonce = verifier.computePayoutNonce(intentId, payoutAddress);
        bytes32 proofNonce = bytes32((publicInputs[2] << 128) | publicInputs[3]);
        if (proofNonce != expectedNonce) revert InvalidClaimProof();

        if (!verifier.verifyGroth16Proof(proof, publicInputs)) {
            revert InvalidClaimProof();
        }

        _completeClaim(intentId, intent, payoutAddress, true);
    }

    // -------------------------------------------------------------------------
    // 4C. Gasless Private Claim via Off-Chain Google OAuth Attestation
    // -------------------------------------------------------------------------

    /**
     * @notice Releases settled encrypted tokens directly to any chosen `payoutAddress`
     *         via an ECDSA signature from `trustedAttester` after Google RS256 OAuth
     *         verification — zero wallet connection, zero gas, and zero email calldata.
     */
    function claimWithAttestation(
        uint256 intentId,
        address payoutAddress,
        uint64 deadline,
        bytes calldata signature
    ) external {
        SealedIntent storage intent = _intents[intentId];
        if (intent.sender == address(0)) revert IntentNotFound();
        if (intent.status != IntentStatus.Settled) revert IntentNotSettled();
        if (block.timestamp > intent.claimExpiry || block.timestamp > deadline) revert ClaimExpired();
        if (payoutAddress == address(0) || signature.length != 65) revert InvalidClaimProof();

        bytes32 structHash = keccak256(
            abi.encode(
                ATTEST_TYPEHASH,
                block.chainid,
                address(this),
                intentId,
                intent.recipientCommitment,
                payoutAddress,
                deadline
            )
        );
        bytes32 ethSigned = keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", structHash));

        bytes32 r;
        bytes32 s;
        uint8 v;
        assembly {
            r := calldataload(signature.offset)
            s := calldataload(add(signature.offset, 0x20))
            v := byte(0, calldataload(add(signature.offset, 0x40)))
        }
        if (v < 27) v += 27;
        if (
            (v != 27 && v != 28) ||
            uint256(s) > 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0
        ) {
            revert InvalidClaimProof();
        }

        address recovered = ecrecover(ethSigned, v, r, s);
        if (recovered == address(0) || recovered != trustedAttester) revert InvalidClaimProof();

        _completeClaim(intentId, intent, payoutAddress, false);
    }

    function _completeClaim(
        uint256 intentId,
        SealedIntent storage intent,
        address payoutAddress,
        bool verifiedWithGroth16
    ) internal {
        bytes32 payoutNonce = verifier.computePayoutNonce(intentId, payoutAddress);
        if (usedNullifiers[payoutNonce]) revert NullifierAlreadyUsed();
        usedNullifiers[payoutNonce] = true;

        intent.status = IntentStatus.Claimed;

        address tokenOutAddr = address(intent.tokenOut);
        FHE.allowTransient(intent.settledAmountOut, tokenOutAddr);
        intent.tokenOut.confidentialTransfer(payoutAddress, intent.settledAmountOut);

        emit SealedIntentClaimed(intentId, payoutAddress, payoutNonce, verifiedWithGroth16);
    }

    // -------------------------------------------------------------------------
    // 5. Refund After Expiry
    // -------------------------------------------------------------------------

    function refundExpired(uint256 intentId) external {
        SealedIntent storage intent = _intents[intentId];
        if (intent.sender == address(0)) revert IntentNotFound();
        if (msg.sender != intent.sender) revert OnlySender();
        if (block.timestamp <= intent.claimExpiry) revert NotExpiredYet();

        if (intent.status == IntentStatus.Open) {
            intent.status = IntentStatus.Refunded;
            address tokenInAddr = address(intent.tokenIn);
            FHE.allowTransient(intent.amountIn, tokenInAddr);
            intent.tokenIn.confidentialTransfer(intent.sender, intent.amountIn);
        } else if (intent.status == IntentStatus.Settled) {
            intent.status = IntentStatus.Refunded;
            address tokenOutAddr = address(intent.tokenOut);
            FHE.allowTransient(intent.settledAmountOut, tokenOutAddr);
            intent.tokenOut.confidentialTransfer(intent.sender, intent.settledAmountOut);
        } else {
            revert IntentNotOpen();
        }

        emit SealedIntentRefunded(intentId, intent.sender);
    }

    // -------------------------------------------------------------------------
    // Read-Only Views (Public Metadata + Encrypted Ciphertext Handles)
    // -------------------------------------------------------------------------

    function getIntentMeta(uint256 intentId)
        external
        view
        returns (
            address sender,
            address tokenIn,
            address tokenOut,
            bytes32 recipientCommitment,
            uint64 bidDeadline,
            uint64 claimExpiry,
            IntentStatus status,
            uint256 quoteCount,
            string memory nearConfidentialRoute
        )
    {
        SealedIntent storage intent = _intents[intentId];
        return (
            intent.sender,
            address(intent.tokenIn),
            address(intent.tokenOut),
            intent.recipientCommitment,
            intent.bidDeadline,
            intent.claimExpiry,
            intent.status,
            intent.solvers.length,
            intent.nearConfidentialRoute
        );
    }

    function getIntentEncryptedHandles(uint256 intentId)
        external
        view
        returns (
            euint64 amountInHandle,
            euint64 minAmountOutHandle,
            euint64 settledAmountOutHandle
        )
    {
        SealedIntent storage intent = _intents[intentId];
        return (intent.amountIn, intent.minAmountOut, intent.settledAmountOut);
    }

    function getIntentSolvers(uint256 intentId) external view returns (address[] memory) {
        return _intents[intentId].solvers;
    }

    function getSolverQuoteHandle(
        uint256 intentId,
        address solver
    ) external view returns (euint64) {
        return _quotes[intentId][solver];
    }
}
