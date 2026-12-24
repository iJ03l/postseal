import { createContext, createElement, useContext, useMemo } from "react";
import { createPostseal, } from "@postseal/core";
const PostsealContext = createContext(null);
export function PostsealProvider({ children, ...config }) {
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
export function usePostseal() {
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
            if (typeof window === "undefined")
                return;
            window.open(claimLink, "postseal-claim", "popup=yes,width=480,height=720");
        },
    };
}
export function ClaimButton({ claimLink, label = "Claim" }) {
    const { openClaim } = usePostseal();
    return createElement("button", {
        type: "button",
        onClick: () => openClaim(claimLink),
    }, label);
}
