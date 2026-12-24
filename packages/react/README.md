# @postseal/react

Unaudited 0.1 draft. Wrap the app in `PostsealProvider`, call `usePostseal`, and open the shared claim popup with `ClaimButton`. `Claim` shows the app name and payout account, verifies attestation, and only then asks for a Google token.

The integrator supplies `googleClientId`. There is no default client ID.

The shortest integration is in the repository README. It is copied from a test that passes.
