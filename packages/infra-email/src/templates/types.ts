import type { SignInLinkEmailData } from "./sign-in-link";

export const EMAIL_TEMPLATE_VALUES = { SIGN_IN_LINK: "SIGN_IN_LINK" } as const;

export type EmailTemplate = (typeof EMAIL_TEMPLATE_VALUES)[keyof typeof EMAIL_TEMPLATE_VALUES];

/** Required data for each template; adding a template without an entry here fails typechecking. */
export type TemplateDataMap = {
  [EMAIL_TEMPLATE_VALUES.SIGN_IN_LINK]: SignInLinkEmailData;
};
