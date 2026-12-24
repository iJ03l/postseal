import { parseAbi } from "viem";

export const CONFIDENTIAL_TOKEN_ABI = parseAbi([
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function faucetMint(address to, uint64 clearAmount) returns (bytes32)",
  "function setOperator(address operator, uint48 until)",
  "function isOperator(address holder, address spender) view returns (bool)",
  "function confidentialBalanceOf(address account) view returns (bytes32)",
]);

export const SEALED_INTENTS_ABI = parseAbi([
  "function nextIntentId() view returns (uint256)",
  "function registeredSolvers(address) view returns (bool)",
  "function registerSolver()",
  "function createSealedIntent(address tokenInAddr, address tokenOutAddr, bytes32 encAmountIn, bytes32 encMinAmountOut, bytes inputProof, bytes32 recipientCommitment, uint64 bidDeadline, uint64 claimExpiry, string nearConfidentialRoute) returns (uint256 intentId)",
  "function submitSealedQuote(uint256 intentId, bytes32 encQuoteOut, bytes inputProof)",
  "function settleIntent(uint256 intentId)",
  "function claimWithCommitment(uint256 intentId, bytes32 salt, bytes normalizedEmail, address payoutAddress)",
  "function getIntentMeta(uint256 intentId) view returns (address sender, address tokenIn, address tokenOut, bytes32 recipientCommitment, uint64 bidDeadline, uint64 claimExpiry, uint8 status, uint256 quoteCount, string nearConfidentialRoute)",
  "function getIntentEncryptedHandles(uint256 intentId) view returns (bytes32 amountInHandle, bytes32 minAmountOutHandle, bytes32 settledAmountOutHandle)",
]);
