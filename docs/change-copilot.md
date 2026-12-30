# Change Copilot

Use **Copilot** in configuration details, the review drawer or a configuration version. A local change overview opens on the right. A reviewer can ask for a summary, choose a suggested question or type a question. Only an explicit question starts a provider request. Closing the drawer clears its conversation.

## Installation and setup

Deploy the Prisma migration `20261229194500_change_copilot` before rolling out the client and server. Use the installation's regular encryption key management. The server stores encrypted provider credentials in the dedicated Copilot settings table. Preserve the encryption key across upgrades.

In SaaS, open **Platform Admin → AI** to allow providers and model IDs. A zero monthly token allowance allows organization keys only. For included usage, enter a platform key for each funded provider and set the monthly token allowance per organization. An organization key still has to use an allowed provider and model. Disabling a provider blocks future requests.

In **Settings → AI → AI Copilot**, organization administrators choose **Built-in (platform)** or **My provider** as the default, select a model, choose apps, enable Copilot and save. Each billing source remembers its own model. The built-in option stays unavailable until funded. Before the first platform policy is saved, organization keys can use the supported providers. Once a policy exists, its restrictions apply even if every provider is disabled. Open **AI agents** in the same screen for external assistants. Turn on **All current and future apps** to include new installations automatically. Community requires its own provider key. One organization-owned key is stored per organization. Changing the vendor under My provider and saving replaces that connection. Selecting the built-in default retains the organization key. Use the Remove button and disable Copilot to clear the saved key.

Each credential field links to the provider’s key page or setup instructions. Use a chat-capable model ID that the provider account can access. For **Google Gemini**, enter a [Gemini API key](https://aistudio.google.com/apikey) and a model ID such as `gemini-helium`. Veltrix uses Google's [OpenAI-compatible chat endpoint](https://ai.google.dev/gemini-api/docs/openai). Existing SaaS policies keep Gemini disabled until a platform admin allows it. Bedrock uses a regional Bedrock API key and a Converse-compatible model or inference profile. Hugging Face uses an access token with inference permissions. Saving the form checks the configuration locally. A successful answer confirms the remote connection.

## What gets shared

Veltrix checks canvas access and organization ownership. It looks up the selected event on the same canvas or compares the most recent field snapshots. It sends the app and type, app-defined type description, field names and limited change information, dependency types, approval states, deployment status and health, and counts of discussions, tickets and unresolved drift. The review includes up to eight environments, twelve relationships per environment, six deployments, thirty approval records and forty field changes. Environment references use local numbers. A historical change and the current deployment state can differ.

The question and up to three previous questions go to the selected provider. Do not include secrets or personal data. Raw snapshots, free-text field values, reviewer identities, ticket contents, comment bodies and connection secrets are excluded from the generated context. Treat model output as advice. Copilot has no write tools.

## Included usage

The server reserves a conservative prompt estimate plus the output limit and overhead before each paid request. This can block a request near the limit even if the actual response would be short. The server reconciles against reported usage. Missing usage retains the reservation. A failed request releases it. A worker terminated during a request can leave an outstanding reservation until the next UTC month. Organization keys use the organization's own provider billing.

## App authors

Apps using the shared canvas, review and history components inherit Copilot. Installed app IDs follow the app manifest. Keep configuration type descriptions accurate and avoid putting secrets into identifiers or descriptions. For a custom host page, render the shared `Copilot` trigger with the saved canvas ID, display title and optional central configuration history entry ID. The server resolves context from the authenticated session.
