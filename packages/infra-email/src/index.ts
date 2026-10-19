export { EmailService } from "./email-service";
export { ResendEmailProvider, type ResendEmailProviderOptions } from "./providers/resend.provider";
export type { EmailMessage, IEmailProvider } from "./providers/email-provider.interface";
export { createSignInLinkSender } from "./sign-in-link-sender";
export { SignInLinkEmail, type SignInLinkEmailData } from "./templates/sign-in-link";
export { EmailTemplateMap } from "./templates";
export { EMAIL_TEMPLATE_VALUES, type EmailTemplate, type TemplateDataMap } from "./templates/types";
