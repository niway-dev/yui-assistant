import { Fact, LegalPage, LegalSection } from "./legal-page";
import { TERMS_PATH } from "./legal-facts";

/**
 * Privacy Policy for Yui (the macOS app and askyui.app).
 *
 * Adapted from the general-knowledge hub's privacy template and its Google sign-in guidance
 * (`legal/privacy-policy-template.md`, `auth/google-sign-in.md` §4). Every statement must match the
 * code on `main`; when the code changes what is collected, sent or stored, change this text and
 * bump `LEGAL_VERSION_DATE`. Facts the repository cannot prove come from `LEGAL_FACTS`.
 */
export function PrivacyPolicy() {
  return (
    <LegalPage
      title="Privacy Policy"
      summary={
        <p>
          What Yui hears and transcribes stays on your Mac. Your Yui account holds who you are (your
          email and the sign-in method you chose), your plan and your Macs. This policy explains
          what is processed, why, and which other companies handle it.
        </p>
      }
    >
      <LegalSection id="controller" title="Who is responsible">
        <p>
          <Fact name="operator" />, based in <Fact name="location" />, operates Yui: the Yui app for
          macOS and the website at askyui.app. For privacy questions or requests, write to{" "}
          <Fact name="contactEmail" />.
        </p>
      </LegalSection>

      <LegalSection id="on-your-mac" title="What stays on your Mac">
        <p>
          Yui transcribes audio on your Mac. The audio it captures from your microphone and from
          your Mac’s system audio, the transcripts, your sessions, notes, profiles and the
          screenshots you take are stored on your Mac. They are not sent to Yui’s servers. The one
          exception is Cloud Sync, which is off by default and only copies profiles, checklists,
          profile notes, scripts, meetings and finalized calls when you turn it on (below).
        </p>
        <p>
          Microphone and screen-recording access are permissions you grant and manage in macOS. The
          app keeps its own logs on your Mac.
        </p>
      </LegalSection>

      <LegalSection id="ai-providers" title="When you choose a cloud AI model">
        <p>
          You decide where answers are generated. With a model that runs on your Mac, your question
          is answered on your Mac. With a cloud provider and your own API key (for example Google
          Gemini, OpenAI or Anthropic), the question and the context you include with it, such as
          parts of the conversation transcript, your profile material and an attached screenshot,
          are sent from your Mac directly to that provider. That request does not pass through Yui’s
          servers, and the provider handles it under your agreement with them.
        </p>
        <p>
          Your API keys are stored on your Mac, encrypted with the macOS keychain-backed storage,
          and are never sent to Yui.
        </p>
        <p>
          Yui Cloud, where Yui would provide the models, is not available yet. Before it is, this
          policy will be updated to say what it sends and to whom.
        </p>
      </LegalSection>

      <LegalSection id="account" title="Your account">
        <p>When you create a Yui account on askyui.app, we process:</p>
        <ul>
          <li>your email address and whether it has been verified;</li>
          <li>
            your name and profile picture address, when the sign-in provider you chose shares them;
          </li>
          <li>account, sign-in method and session identifiers, and when they were created;</li>
          <li>
            for each signed-in browser session, its IP address and browser information (user agent);
          </li>
          <li>the plan you choose and its status;</li>
          <li>
            for each Mac linked to your account: its name, macOS version, Yui version and when it
            last checked in.
          </li>
        </ul>
        <p>
          Yui does not ask for or store a password. You sign in with Google, GitHub, Apple or a link
          sent to your email.
        </p>
      </LegalSection>

      <LegalSection id="cloud-sync" title="Cloud Sync (optional)">
        <p>
          Cloud Sync is off by default. When you turn it on in Settings, Yui copies your profiles
          (instructions and checklist), profile reference notes, app-wide scripts, meetings and
          finalized calls to your Yui account on Convex so another Mac signed in to the same account
          can use them. A finalized call includes its session metadata, transcript event log,
          summary (digest), session checklist and structured recaps. Active or in-progress calls
          stay on your Mac until they close. Call audio, screenshots, <code>history.md</code>, API
          keys, credentials and settings are never synced.
        </p>
        <p>
          A synced transcript may contain the speech of third parties on the call, not only your
          own. It is uploaded only after you opt in and the call has closed and finished its
          summary/recap. Do not enable Cloud Sync for calls you cannot share with Yui’s servers.
        </p>
        <p>
          Profiles marked confidential are never uploaded. Calls recorded while their profile is
          confidential are also never uploaded, even if you later remove the confidential mark. If
          you mark a synced profile confidential, Yui deletes all its synced copies on the server,
          including its synced calls and stored event logs, and refuses further uploads for that
          profile; your local copy stays on your Mac. Turning Cloud Sync off stops future syncing
          and keeps any copies already on the server. Deleting the copies on the server is a
          separate control in Settings. Synced copies travel over HTTPS and are encrypted at rest by
          Convex. Cloud Sync does not use end-to-end encryption, so Yui’s servers can read the
          synced copies while they are stored.
        </p>
      </LegalSection>

      <LegalSection id="google" title="Google sign-in and Google user data">
        <p>
          If you choose “Continue with Google”, Yui asks Google only for the <code>openid</code>,{" "}
          <code>email</code> and <code>profile</code> scopes. Google then shares with Yui your
          Google account identifier, your email address, whether Google has verified it, your name
          and your profile picture address.
        </p>
        <p>
          Yui uses this information only to create your Yui account, to sign you in, and to join
          your Google sign-in to an existing Yui account that has the same verified email address.
          Yui calls no other Google API. It does not use Google user data for advertising, does not
          sell it, and does not use it to train AI models.
        </p>
        <p>
          The information is stored in Yui’s account database. The access and refresh tokens Google
          issues are encrypted before they are stored. The identity token Google issues, which
          contains the details listed above, is stored as Google sent it. This data is kept while
          your account exists and is deleted with it (see “Keeping and deleting data”).
        </p>
        <p>
          You can remove Yui’s access at any time from your Google Account, under “Third-party apps
          and services” (myaccount.google.com/connections). That stops new Google sign-ins to Yui;
          to delete what Yui already holds, ask us to delete your account.
        </p>
        <p>
          Yui’s use and transfer of information received from Google APIs to any other app will
          adhere to the{" "}
          <a href="https://developers.google.com/terms/api-services-user-data-policy">
            Google API Services User Data Policy
          </a>
          , including the Limited Use requirements.
        </p>
      </LegalSection>

      <LegalSection id="other-sign-in" title="GitHub, Apple and email sign-in">
        <p>
          <strong>GitHub.</strong> Yui asks for the <code>read:user</code> and{" "}
          <code>user:email</code> scopes. GitHub shares your GitHub user identifier, username, name,
          profile picture address and email addresses with their verification status; Yui keeps the
          one it signs you in with. The access token GitHub issues is encrypted before it is stored.
          You can revoke access in your GitHub settings, under Applications.
        </p>
        <p>
          <strong>Apple.</strong> Apple shares an Apple identifier, an email address (which may be
          an Apple private relay address) and, the first time, the name you choose to share. Tokens
          Apple issues are handled as described for Google.
        </p>
        <p>
          <strong>Email link.</strong> We email you a sign-in link through our email provider. The
          link works for 15 minutes.
        </p>
        <p>
          With every method, Yui joins a new sign-in to an existing account only when the provider
          reports the email address as verified and that account’s email is already verified.
        </p>
      </LegalSection>

      <LegalSection id="use" title="How we use data">
        <p>
          We use account data to create and secure your account, sign you in, show your plan and
          your Macs, send sign-in emails, prevent abuse and meet legal obligations. Processing is
          based on providing the service you asked for, on legal obligations, or on your consent
          where the law requires it. We do not sell personal data, use it for advertising, or train
          AI models on it.
        </p>
      </LegalSection>

      <LegalSection id="cookies" title="Cookies">
        <p>The website sets only the cookies sign-in needs:</p>
        <ul>
          <li>
            a session cookie that keeps you signed in for up to 30 days while you use the site;
          </li>
          <li>a short-lived copy of your session, kept for up to 10 minutes to avoid lookups;</li>
          <li>
            a short-lived cookie that protects the round trip to Google, GitHub or Apple during
            sign-in.
          </li>
        </ul>
        <p>The website runs no analytics and sets no advertising cookies.</p>
      </LegalSection>

      <LegalSection id="processors" title="Who else processes data">
        <ul>
          <li>Cloudflare hosts the askyui.app website.</li>
          <li>
            Convex hosts the database that holds accounts, sessions, plans and Macs. Any Cloud Sync
            copies you choose to store are held there too.
          </li>
          <li>Resend delivers sign-in emails.</li>
          <li>Google, GitHub and Apple, when you choose to sign in with them.</li>
        </ul>
        <p>
          These providers may process data outside your country, in the regions where they operate.
          We do not promise that data stays in a single country or region. If a provider changes, we
          will update this list. Yui does not sell anything yet, so no payment provider receives
          your data; one will be listed here before payments start.
        </p>
      </LegalSection>

      <LegalSection id="diagnostics" title="Diagnostics">
        <p>
          The Mac app writes logs to your Mac. It does not send telemetry or crash reports to Yui.
          If optional diagnostics are added, they will be off until you turn them on, and this
          policy will be updated first.
        </p>
      </LegalSection>

      <LegalSection id="retention" title="Keeping and deleting data">
        <p>
          We keep account data while your account exists. Sessions expire after 30 days and sign-in
          links after 15 minutes. Synced copies created by Cloud Sync (profiles, notes, scripts,
          meetings and finalized calls, including stored event logs) stay until you delete them in
          Settings or delete your account. To delete your account, write to{" "}
          <Fact name="contactEmail" /> from the address on the account. Deleting it removes your
          account together with its sessions, linked sign-in methods, plan, Macs and synced copies.
          Backups held by our database provider may keep a copy for a limited time, and we may keep
          records the law requires.
        </p>
        <p>
          Deleting your account does not delete anything on your Mac. What Yui stores there stays
          under your control.
        </p>
      </LegalSection>

      <LegalSection id="rights" title="Your rights">
        <p>
          You can ask to access, correct, update or delete your personal data, to object to its
          processing, and to receive a copy of it. Write to <Fact name="contactEmail" /> from the
          address on your account; we may ask for reasonable information to confirm it is you. You
          can also complain to the data protection authority where you live.
        </p>
      </LegalSection>

      <LegalSection id="security" title="Security">
        <p>
          Connections to askyui.app use HTTPS, provider tokens are encrypted before storage, and Yui
          stores no passwords. No system removes every risk; tell us at <Fact name="contactEmail" />{" "}
          if you suspect someone else has access to your account.
        </p>
      </LegalSection>

      <LegalSection id="changes" title="Changes to this policy">
        <p>
          When our practices change we update this policy and its date. We tell you about material
          changes by email or in the service before they take effect. A change does not authorise a
          new use of your data that needs your consent. See also the{" "}
          <a href={TERMS_PATH}>Terms of Service</a>.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
