import type { JSX } from "react";
import { SignInLinkEmail } from "./sign-in-link";
import { EMAIL_TEMPLATE_VALUES, type EmailTemplate, type TemplateDataMap } from "./types";

export const EmailTemplateMap: {
  [K in EmailTemplate]: {
    subject: (data: TemplateDataMap[K]) => string;
    component: (data: TemplateDataMap[K]) => JSX.Element;
  };
} = {
  [EMAIL_TEMPLATE_VALUES.SIGN_IN_LINK]: {
    subject: () => "Sign in to Yui",
    component: SignInLinkEmail,
  },
};
