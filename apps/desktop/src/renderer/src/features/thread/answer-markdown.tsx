import { memo } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import styles from "./answer-markdown.module.css";

/**
 * An answer, rendered as the Markdown the model actually wrote.
 *
 * Every provider in this app returns Markdown, and the panel used to print it
 * verbatim — literal ``` fences, `**bold**` asterisks and `*` bullets, in the
 * one surface a person reads mid-call. A fenced code block is the case that
 * matters: the assistant is asked for code constantly, and unrendered code is
 * the hardest thing on the screen to read at a glance.
 *
 * Deliberately no `rehype-raw` and no HTML passthrough. This text comes from a
 * model, which means it is untrusted input rendered inside a privileged
 * renderer; `react-markdown` escapes embedded HTML by default, and that
 * default is the security boundary here, not a styling preference. GFM is
 * enabled for tables, strikethrough and task lists — syntax models emit
 * constantly — and nothing else is added.
 *
 * Memoised on `text` because a streaming answer re-renders on every token.
 */
function AnswerMarkdownImpl({ text, className }: { text: string; className?: string }) {
  return (
    <div className={[styles.markdown, className].filter(Boolean).join(" ")}>
      <Markdown
        remarkPlugins={[remarkGfm]}
        components={{
          // Links open nowhere: this renderer has no browser to navigate and
          // no business following a model-supplied URL. The text stays
          // readable. The address rides along as the accessible description
          // (never a native tooltip: the OS draws those into screen shares).
          a: ({ children, href }) => (
            <span className={styles.link} aria-description={href}>
              {children}
            </span>
          ),
        }}
      >
        {text}
      </Markdown>
    </div>
  );
}

export const AnswerMarkdown = memo(
  AnswerMarkdownImpl,
  (prev, next) => prev.text === next.text && prev.className === next.className,
);
