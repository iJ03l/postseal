import { type ReactNode } from "react";
import { type ClaimInput, type PayInput, type Payment, type Postseal, type PostsealConfig, type SendResult, type Status } from "@postseal/core";
export type PostsealProviderProps = PostsealConfig & {
    children?: ReactNode;
};
export declare function PostsealProvider({ children, ...config }: PostsealProviderProps): import("react").FunctionComponentElement<import("react").ProviderProps<Postseal | null>>;
export type PostsealHook = {
    pay: (input: PayInput) => Promise<Payment>;
    status: (claimId: string) => Promise<Status>;
    claim: (input: ClaimInput) => Promise<SendResult>;
    refund: (claimId: string) => Promise<SendResult>;
    openClaim: (claimLink: string) => void;
};
export declare function usePostseal(): PostsealHook;
export type ClaimButtonProps = {
    claimLink: string;
    label?: string;
};
export declare function ClaimButton({ claimLink, label }: ClaimButtonProps): import("react").DetailedReactHTMLElement<{
    type: string;
    onClick: () => void;
}, HTMLElement>;
