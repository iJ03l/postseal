# Testnet runs

Status: tested with synthetic data. These runs used a synthetic token, the dstack simulator, and the `test-fakes` wasm. They are not a Google token, not real TDX hardware, and not Confidential Intents.

Attestation has not yet run on real TDX hardware.

Testnet has no `intents.near`. The wrap and credit route below used mock wrap and mock intents. Those mocks are labelled SIMULATED.

## Wrap and credit route

This run used the production-shaped payout route: the contract wraps, then credits the bound payout account. The mocks are not `wrap.near` and not `intents.near`.

- Escrow: `postseal-escrow-bba37bad.testnet`
- Mock wrap: `postseal-wrap-7731dba1.testnet`
- Mock intents: `postseal-mock-a880041b.testnet`
- Sender: `postseal-sender-ad1d2a8d.testnet`
- Code hash: `2a0feecd7353dea9e01b10532b520680f2dc9f794364b3fa1128db0501f8e423`
- Build: `test-fakes`
- Payout route: `confidential-intents`
- Bound payout account: `recipient-implicit.near`

| Step | Result | Link |
| --- | --- | --- |
| Success wrap and credit | paid | https://explorer.testnet.near.org/transactions/66xfatNY5xnLEoAx6NXe3RMjYe8Bs4ufX6sLCYCeTcGM |
| Failed wrap | payout_failed, step wrap | https://explorer.testnet.near.org/transactions/dSGjXpfx3NUKRHwNrFCbZHvooY1XtJdZZFZxDWnZEqf |
| Retry after failed wrap | paid | https://explorer.testnet.near.org/transactions/fwwBi1vRtNRTqfUK4cNqVmXAYvhWdxDFEQ2mKChFjpS |
| Failed deposit | payout_failed, step deposit | https://explorer.testnet.near.org/transactions/5BZeMzrcH5kkdEaoUZQe854VJtrHH6md1gKy8qcXiDGk |
| Sender refund during the recovery window | rejected, log `recipient recovery window is still open` | https://explorer.testnet.near.org/transactions/3tzHH6q3o6hdHQtKp1Nn6JHeQ41UhnAoathrjGdFQwTn |
| Recovery to the recipient | recovered | https://explorer.testnet.near.org/transactions/9B7xs13mMJchjZ1NWBqxnF6WBeLrpv9yh1qhdKNpW54y |

RPC read-back after the run: claim 1 paid, claim 2 paid, claim 3 recovered. The success claim burnt 84.223 TGas, transaction plus receipts. The success logs include `SIMULATED_WRAP` and `SIMULATED_INTENTS_DEPOSIT`.

This route stops at the public credit. It does not run the claim page shield.

## Earlier mock shield run

An earlier developer-kit run used a mock shield, not the wrap and credit route. That run is kept here as history.

- Synthetic escrow: `postseal-escrow-82b1b85f.testnet`
- Mock intents: `postseal-mock-a2409335.testnet`
- Sender: `postseal-sender-51c016b9.testnet`
- Google registry escrow: `postseal-google-2aa993cf.testnet`

| Step | Result | Link |
| --- | --- | --- |
| Deploy mock | succeeded | https://testnet.nearblocks.io/txns/EMyWwuRA9aprCM3Zj2jTBQaM5GSaxKjA3q5AJbuX8dNH |
| Init mock | succeeded | https://testnet.nearblocks.io/txns/EiVvqdWJbor4jg8aozfymV41Eke3CrgkzbVJjeRrCBji |
| Deploy escrow | succeeded | https://testnet.nearblocks.io/txns/2EvRwEGcTHbC3oHdyUeADaLYjL8mK1SShMLV9tzDZYT5 |
| Init escrow | succeeded | https://testnet.nearblocks.io/txns/CLTL5ZwEXpEDvqoxD2AnrPAQ9vEB3VSXVoXeukis6Dm5 |
| Create claim 1 | succeeded | https://testnet.nearblocks.io/txns/GZbqcaLta1x24AbJ4ahWc4M5hHKnVuBhTGiDuTGKjinD |
| Claim through the simulator prover | succeeded | https://testnet.nearblocks.io/txns/Hvx6Na9N26kJhgkZZqcXe5LdmiPUReRfHs7z47VM7MsZ |
| Double claim | failed as expected | https://testnet.nearblocks.io/txns/4s1n6Znponaj858VM8oWcMeXi4wwXD8m7XWEFL7nvgWv |
| Create claim 2 | succeeded | https://testnet.nearblocks.io/txns/EkmV1aQGhVZ7JPwDmBfRLj2qu6VbMnHTU5Z3ZJDZ9f9K |
| Replay onto another claim | failed as expected | https://testnet.nearblocks.io/txns/J3ksHHyKw9WG8QNtKuN2SFkMKK7ztrUcc6Z5EcdEe6T3 |
| Redirected payout | failed as expected | https://testnet.nearblocks.io/txns/F8kyrxzcPdM2mX16mbLNhmprDzK8KstYsGVp4nejxKiK |
| Refund after expiry | succeeded | https://testnet.nearblocks.io/txns/GTw339YiGD1fYkLn967rHE64JfB2kfchHiPDYxFoT2pn |
| Deploy Google registry escrow | succeeded | https://testnet.nearblocks.io/txns/tku6WTgTMrqKznqXnoLjLgpvzJGAHXZi5QZP8XTqxzX |
| Init Google registry escrow | succeeded | https://testnet.nearblocks.io/txns/75k36Ca8XJw3XxSF6gfuugyKE89JoCCYC8t4UGDBjXkV |
| Create Google registry claim | succeeded | https://testnet.nearblocks.io/txns/5viFHuBa5HazpZ35y4zC76wLnthKWu7Web6H6TygMtDf |
| Google registry rejects synthetic key | failed as expected | https://testnet.nearblocks.io/txns/3DsVjiPEnzrP6SBKEXDXigWgZcFj84YWCL614tYrr3SY |

Claim gas burnt on that earlier successful synthetic claim was 69146291938550.
