import { createContext, createElement, useContext, useMemo, type ReactNode } from "react";
import {
  createPostseal,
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
