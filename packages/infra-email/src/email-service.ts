import { render } from "@react-email/render";
import type { IEmailProvider } from "./providers/email-provider.interface";
import { EmailTemplateMap } from "./templates";
import type { EmailTemplate, TemplateDataMap } from "./templates/types";

/** Renders a template to HTML and plain text, then hands one message to the provider. */
export class EmailService {
  constructor(
    private readonly provider: IEmailProvider,
    private readonly from: string,
  ) {}

  /** Rejects when rendering or delivery fails; the caller decides what the user sees. */
  async sendEmail<T extends EmailTemplate>(
    template: T,
    to: string,
    data: TemplateDataMap[T],
  ): Promise<void> {
    const entry = EmailTemplateMap[template];
    const subject = entry.subject(data);
    const element = entry.component(data);
    const [html, text] = await Promise.all([render(element), render(element, { plainText: true })]);
    await this.provider.send({ to, from: this.from, subject, html, text });
  }
}
