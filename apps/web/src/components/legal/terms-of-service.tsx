import { Fact, LegalPage, LegalSection } from "./legal-page";
import { PRIVACY_PATH } from "./legal-facts";

/**
 * Terms of Service for Yui (the macOS app and askyui.app).
 *
 * Adapted from the general-knowledge hub's terms template (`legal/terms-and-conditions-template.md`)
 * for what Yui is today: a macOS app that transcribes on the Mac, an account on askyui.app, and no
 * paid plan on sale yet. Facts the repository cannot prove come from `LEGAL_FACTS`. Bump
 * `LEGAL_VERSION_DATE` with every change.
 */
export function TermsOfService() {
  return (
    <LegalPage
      title="Terms of Service"
      summary={
        <p>
          These terms cover the Yui app for macOS and the website at askyui.app. In short: your
          conversations and content stay yours, you are responsible for how and where you use Yui,
          and AI answers can be wrong.
        </p>
      }
    >
      <LegalSection id="who" title="Who we are and accepting these terms">
        <p>
          <Fact name="operator" />, based in <Fact name="location" />, operates Yui. You can reach
          us at <Fact name="contactEmail" />. By creating an account or using Yui you accept these
          terms. The <a href={PRIVACY_PATH}>Privacy Policy</a> explains how data is handled;
          accepting these terms is not consent to advertising or to new uses of your data. If you do
          not accept them, do not create an account or use Yui.
        </p>
      </LegalSection>

      <LegalSection id="service" title="What Yui is">
        <p>
          Yui is an assistant for live conversations on macOS. It transcribes audio on your Mac and
          answers your questions with an AI model you choose: one that runs on your Mac, or a cloud
          provider you connect with your own API key. The askyui.app website holds your account,
          your plan and the list of your Macs. Using Yui requires an account.
        </p>
      </LegalSection>

      <LegalSection id="account" title="Your account">
        <p>
          You create and sign in to your account with Google, GitHub, Apple or a link sent to your
          email. You are responsible for the security of the account you sign in with: anyone who
          controls that Google, GitHub or Apple account, or that email inbox, can sign in to your
          Yui account. Tell us promptly if you suspect unauthorised access.
        </p>
        <p>
          You must be legally able to enter into a contract, and authorised if you act for an
          organisation. Keep your account information accurate, use one account per person, and do
          not share an account to get around limits or to impersonate someone.
        </p>
      </LegalSection>

      <LegalSection id="conversations" title="Conversations and the people in them">
        <p>
          Yui listens to conversations you take part in. You are responsible for having any consent
          or permission that the law, or the people you talk to, require before Yui captures a
          conversation, and for following the rules that apply to it, such as an employer’s, a
          platform’s or an exam’s. Do not use Yui where its use is not allowed.
        </p>
      </LegalSection>

      <LegalSection id="answers" title="AI answers can be wrong">
        <p>
          Answers come from AI models and can be inaccurate, incomplete or out of date. Check them
          before you rely on them, especially for decisions with legal, medical, financial or safety
          consequences.
        </p>
      </LegalSection>

      <LegalSection id="providers" title="AI providers you connect">
        <p>
          When you connect a cloud AI provider with your own API key, your use of that provider is
          governed by your agreement with it, including its fees and limits. We do not control or
          answer for that provider’s service.
        </p>
      </LegalSection>

      <LegalSection id="content" title="Your content stays yours">
        <p>
          You keep all rights to your conversations, notes, profiles and other content. Yui stores
          them on your Mac by default. If you turn on the optional Cloud Sync feature, the profiles,
          notes, scripts, meetings and finalized calls you choose to sync (including their
          transcript event logs, summaries and recaps) are copied to your account’s storage on
          Convex so your other signed-in Macs can reach them. Call audio, screenshots and
          confidential profiles or calls stay on your Mac. These terms give us no right to sell your
          content or to train AI models on it.
        </p>
      </LegalSection>

      <LegalSection id="software" title="The software">
        <p>
          Yui and its proprietary parts belong to their owners. Open-source components remain under
          their own licences, and these terms do not restrict the rights those licences grant. Do
          not access our systems or other people’s data without authorisation, or use Yui to
          infringe anyone’s rights.
        </p>
      </LegalSection>

      <LegalSection id="evolves" title="Yui changes over time">
        <p>
          We may add, change or retire features, change system requirements and providers, and ask
          you to update the app for security or compatibility. Routine changes can happen without
          individual notice. Experimental features may be unstable and are not a promise that they
          will stay. Changes that materially harm a service you paid for follow the notice and
          transition the law requires.
        </p>
      </LegalSection>

      <LegalSection id="plans" title="Free use and paid plans">
        <p>
          Yui does not sell anything yet. Free features and allowances may change. If we offer paid
          plans, we will show the price, taxes, limits, renewal and cancellation terms before you
          buy, and we will never turn a free account into a paid one without your express agreement.
          Refund rights the law gives you are unaffected.
        </p>
      </LegalSection>

      <LegalSection id="availability" title="Availability">
        <p>
          We provide Yui as available and make reasonable efforts to keep it running. We do not
          promise uninterrupted or error-free operation, compatibility with every Mac, or a specific
          service level unless agreed in writing. Maintenance and events outside our control may
          affect the service; this does not remove our legal obligations.
        </p>
      </LegalSection>

      <LegalSection id="suspension" title="Suspension and closing your account">
        <p>
          We may limit or suspend an account for serious breaches of these terms, fraud, abuse,
          security risks or legal requirements. We act proportionately and explain why where we can;
          urgent cases may need immediate action. You can ask us to review a decision by email. You
          can stop using Yui and ask us to close your account at any time.
        </p>
      </LegalSection>

      <LegalSection id="liability" title="Liability">
        <p>
          To the extent the law allows, Yui is provided as is and as available, without warranties
          beyond those we give expressly or the law requires. Where a limitation is enforceable in a
          business relationship, indirect damages and lost profits are excluded and our total
          liability is limited to what you paid us for the service in the 12 months before the
          event. These limits do not apply to intentional misconduct, gross negligence, data
          protection obligations, or consumer rights and liabilities that cannot be limited.
        </p>
      </LegalSection>

      <LegalSection id="misuse" title="Responsibility for misuse">
        <p>
          You are responsible for harm caused by your unlawful use of Yui or your breach of these
          terms, as the applicable law provides. This does not cover harm we cause, and it does not
          waive any consumer right.
        </p>
      </LegalSection>

      <LegalSection id="changes" title="Changes to these terms">
        <p>
          We may update these terms as Yui, its providers or the law change, and we publish the new
          date. We tell you about material changes by email or in the service before they take
          effect, normally at least 30 days ahead; urgent legal or security changes may apply
          sooner. Changes do not apply retroactively to existing disputes. If you do not accept a
          change, you can stop using Yui and close your account.
        </p>
      </LegalSection>

      <LegalSection id="law" title="Applicable law">
        <p>
          These terms are governed by <Fact name="governingLaw" />, without taking away the
          mandatory protections of the place where you live. You can contact us to try to resolve a
          problem, but you do not have to before going to the competent authorities or courts. There
          is no mandatory arbitration. If a provision is unenforceable, the rest still applies.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
