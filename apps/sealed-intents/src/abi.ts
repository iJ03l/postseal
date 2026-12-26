import { parseAbi } from "viem";

export const CONFIDENTIAL_TOKEN_ABI = parseAbi([
  "function setOperator(address operator, uint48 until)",
  "function isOperator(address holder, address spender) view returns (bool)",
  "function confidentialBalanceOf(address account) view returns (bytes32)",
]);

export const SEALED_INTENTS_ABI = parseAbi([
  "function nextIntentId() view returns (uint256)",
  "function createSealedIntent(address tokenInAddr, address tokenOutAddr, bytes32 encAmountIn, bytes32 encMinAmountOut, bytes inputProof, bytes32 recipientCommitment, uint64 bidDeadline, uint64 claimExpiry, string nearConfidentialRoute) returns (uint256 intentId)",
  "function claimWithCommitment(uint256 intentId, bytes32 salt, bytes normalizedEmail, address payoutAddress)",
]);
