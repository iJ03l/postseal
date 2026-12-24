import {
  createContext,
  createElement,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  createPostseal,
  parseClaimLink,
  type ClaimInput,
  type PayInput,
  type Payment,
  type Postseal,
  type PostsealConfig,
  type SendResult,
  type Status,
} from "@postseal/core";

const PostsealContext = createContext<Postseal | null>(null);

export type PostsealProviderProps = PostsealConfig & {
  children?: ReactNode;
};

export function PostsealProvider({ children, ...config }: PostsealProviderProps) {
  const client = useMemo(() => createPostseal(config), [
    config.contractId,
    config.rpcUrl,
    config.audience,
    config.claimBaseUrl,
    config.network,
    config.appName,
    config.proverUrl,
    config.pccsUrl,
    config.tee,
    config.expectedMeasurements,
    config.verifyQuote,
    config.allowSimulator,
    config.send,
  ]);
  return createElement(PostsealContext.Provider, { value: client }, children);
}

export type PostsealHook = {
  pay: (input: PayInput) => Promise<Payment>;
  status: (claimId: string) => Promise<Status>;
  claim: (input: ClaimInput) => Promise<SendResult>;
  refund: (claimId: string) => Promise<SendResult>;
  verifyClaimServer: () => Promise<void>;
  openClaim: (claimLink: string) => void;
};

export function usePostseal(): PostsealHook {
  const client = useContext(PostsealContext);
  if (!client) {
    throw new Error("usePostseal must be used inside PostsealProvider.");
  }
  return {
    pay: (input) => client.pay(input),
    status: (claimId) => client.status(claimId),
    claim: (input) => client.claim(input),
    refund: (claimId) => client.refund(claimId),
    verifyClaimServer: () => client.verifyClaimServer(),
    openClaim: (claimLink) => {
      if (typeof window === "undefined") return;
      window.open(claimLink, "postseal-claim", "popup=yes,width=480,height=720");
    },
  };
}

export type ClaimButtonProps = {
  claimLink: string;
  label?: string;
};

export function ClaimButton({ claimLink, label = "Claim" }: ClaimButtonProps) {
  const { openClaim } = usePostseal();
  return createElement(
    "button",
    {
      type: "button",
      onClick: () => openClaim(claimLink),
    },
    label,
  );
}

export type ClaimProps = {
  claimLink: string;
  googleClientId: string;
  appName?: string;
  getIdToken: (input: { googleClientId: string; nonceHint: string }) => Promise<string>;
};

export function Claim({ claimLink, googleClientId, appName, getIdToken }: ClaimProps) {
  const { claim, verifyClaimServer } = usePostseal();
  const parts = parseClaimLink(claimLink);
  const [payoutAccount, setPayoutAccount] = useState("");
  const [status, setStatus] = useState("Enter the payout account. The token is sent only after attestation succeeds.");
  const shownApp = (appName || parts.appName || "postseal claim").slice(0, 80);

  return createElement(
    "div",
    null,
    createElement("p", null, `App: ${shownApp}`),
    createElement("p", null, `Claim ${parts.claimId} on ${parts.contract}`),
    createElement("label", { htmlFor: "postseal-payout" }, "Payout account"),
    createElement("input", {
      id: "postseal-payout",
      value: payoutAccount,
      onChange: (event: { target: { value: string } }) => setPayoutAccount(event.target.value),
    }),
    createElement(
      "p",
      null,
      payoutAccount
        ? `App ${shownApp} will pay ${payoutAccount}. Sign in only if both are correct.`
        : "Check the app name and the payout account before you sign in.",
    ),
    createElement(
      "button",
      {
        type: "button",
        onClick: async () => {
          if (!googleClientId) {
            setStatus("The integrator Google client ID is missing. The token will not be sent.");
            return;
          }
          if (!payoutAccount) {
            setStatus("Enter a payout account before signing in.");
            return;
          }
          try {
            setStatus("Checking attestation.");
            await verifyClaimServer();
            const idToken = await getIdToken({
              googleClientId,
              nonceHint: `${parts.claimId}:${payoutAccount}`,
            });
            setStatus("Claiming.");
            const result = await claim({
              claimId: parts.claimId,
              payoutAccount,
              saltHex: parts.saltHex,
              commitmentHex: parts.commitmentHex,
              idToken,
            });
            setStatus(result.transactionHash ? `Paid. Transaction ${result.transactionHash}.` : "Paid.");
          } catch (error) {
            const message = error instanceof Error ? error.message : "Claim failed.";
            setStatus(message);
          }
        },
      },
      "Claim",
    ),
    createElement("p", null, status),
  );
}
