# Connect an account

These connections belong to the lite app (`npm run lite`).

Open **Connections** in the dashboard. Each provider has a numbered setup flow, an official console link, an official reference and the corresponding settings. Save a provider once, then test it from the same card. You can start with one service and add others when needed.

## Connect a text model

**OpenAI · ChatGPT.** Select **Continue with ChatGPT**, sign in on OpenAI’s authorization page, and grant plan access for the selected workspace. Back in Connections, choose an available model. This path uses OpenAI’s [official local OAuth flow for open-source apps](https://developers.openai.com/siwc/token-sharing-open-source). The workspace’s plan determines eligible models and limits.

**Anthropic · Claude Code.** [Install the native CLI](https://code.claude.com/docs/en/setup), run `claude auth login` in your terminal, and finish signing in through Anthropic. Return to Connections and press **Test connection**. The dashboard calls the installed CLI for approved text tasks. Anthropic handles sign-in and holds the credentials. To disconnect the CLI account itself, use `claude auth logout`. Anthropic’s [authentication terms](https://code.claude.com/docs/en/legal-and-compliance#authentication-and-credential-use) describe the distinction between native Claude Code sign-in and third-party apps.

**OpenAI or Anthropic API.** Select the corresponding API card, enter your own key and model ID, and test the connection. After connecting any one of these options, open **Production → Text assistant** for drafting, rewriting, brainstorming or review.

## Instagram

![Dashboard Instagram setup showing the Meta app, account authorization and token fields](images/instagram-setup.png)

1. Open [Meta’s app dashboard](https://developers.facebook.com/apps/). Create an app with the Instagram API and select **Instagram Login**. Use an Instagram Creator or Business account.
2. In the Instagram product setup, add your professional account and generate a user access token. Your account must have the appropriate app role in development. Follow Meta’s review process for accounts outside your app roles. Obtain `instagram_business_basic` and `instagram_business_content_publishing` for posting. Obtain insights access if your app’s configuration requires it. Follow [Meta’s Instagram Login documentation](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/) for current permissions and supported accounts.
3. Paste the user token into **Connections → Instagram**, save, and click **Test connection**. The test confirms which username is connected. If a token expires, generate or refresh it using Meta and replace the saved value.
4. In **Publishing**, enter a publicly fetchable HTTPS video URL and a caption to create an approval request. Check the request before clicking **Approve and run**. For API details and media requirements, see [Meta’s content publishing guide](https://developers.facebook.com/docs/instagram-platform/content-publishing/).

## YouTube

![Dashboard YouTube setup showing API activation, Desktop OAuth fields and sign-in](images/youtube-setup.png)

1. Select a project in [Google Cloud Console](https://console.cloud.google.com/apis/library/youtube.googleapis.com) and enable **YouTube Data API v3**.
2. Open **Google Auth Platform**. Configure **Branding** and **Audience**. If the audience is external and testing, add the Google account that can manage your channel as a test user.
3. Open **Clients → Create client → Desktop app**. Copy the ID and secret into **Connections → YouTube** and save. Select **Authorize with Google** and complete consent in the browser. The app uses Google’s [desktop OAuth flow with a loopback redirect](https://developers.google.com/identity/protocols/oauth2/native-app).
4. Run **Test connection** and verify the returned channel name. In **Publishing**, upload a workspace video, choose its visibility and request approval. Start with private visibility to verify your own setup. See [Google’s upload documentation](https://developers.google.com/youtube/data/guides/uploading_a_video) for API project requirements and upload behavior.

## Other connections

| Service | Setup reference | Dashboard guide |
| --- | --- | --- |
| Telegram | [Create a bot and obtain its token](https://core.telegram.org/bots/features#creating-a-new-bot). Grant it permission to post to the destination channel. | [Illustrated steps](images/telegram-setup.png) |
| Google Drive | [Enable Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com) and follow the same Desktop OAuth setup as YouTube. | [Illustrated steps](images/drive-setup.png) |
| OpenAI | [Create an API project key and select a model](https://developers.openai.com/api/docs/quickstart). | [Illustrated steps](images/openai-setup.png) |
| Anthropic | [Configure a Claude API workspace and key](https://platform.claude.com/docs/en/api/overview). | [Illustrated steps](images/anthropic-setup.png) |
| Gemini | [Create a Gemini API key through Google AI Studio](https://ai.google.dev/gemini-api/docs/api-key). | [Illustrated steps](images/gemini-setup.png) |
| Claude Code | [Install the CLI](https://code.claude.com/docs/en/setup), sign in from the terminal and enable it in Connections. | [Illustrated steps](images/claude-code-setup.png) |
| ElevenLabs | [Create a scoped API key](https://elevenlabs.io/docs/api-reference/authentication). Grant voice listing and text-to-speech access. | [Illustrated steps](images/elevenlabs-setup.png) |
| fal | [Create an API-scope key](https://fal.ai/docs/documentation/setting-up/authentication) and find the inputs on the individual model page. | [Illustrated steps](images/fal-setup.png) |
| Hedra | [Follow the developer quickstart](https://www.hedra.com/docs/pages/developer/getting_started/quickstart). Use a key with model and job access. | [Illustrated steps](images/hedra-setup.png) |
| Openverse | [Review search endpoints and available licenses](https://api.openverse.org/v1/). Enable anonymous search directly in Connections. | [Illustrated steps](images/openverse-setup.png) |

The setup-only entries also have visual guides: [OpenMontage](images/openmontage-setup.png), [Antigravity](images/antigravity-setup.png), [Hostinger](images/hostinger-setup.png) and [Contabo](images/contabo-setup.png).
