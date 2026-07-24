import type { Components } from "react-markdown";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { cx } from "../../styles/cx";
import styles from "./AIPanel.module.css";

type MarkdownTextProps = {
  text: string;
  className?: string;
};

const components: Components = {
  a: ({ href, children }) => (
    <a href={href} rel="noreferrer noopener" target="_blank">
      {children}
    </a>
  ),
  // Avoid nested <p> margin blowouts inside tight chat bubbles.
  p: ({ children }) => <p className={styles.mdP}>{children}</p>,
  ul: ({ children }) => <ul className={styles.mdList}>{children}</ul>,
  ol: ({ children }) => (
    <ol className={cx(styles.mdList, styles.mdListOrdered)}>{children}</ol>
  ),
  li: ({ children }) => <li className={styles.mdLi}>{children}</li>,
  code: ({ className, children }) => {
    const isBlock = Boolean(className?.includes("language-"));
    if (isBlock) {
      return <code className={className}>{children}</code>;
    }
    return <code className={styles.mdInlineCode}>{children}</code>;
  },
  pre: ({ children }) => <pre className={styles.mdPre}>{children}</pre>,
  blockquote: ({ children }) => (
    <blockquote className={styles.mdQuote}>{children}</blockquote>
  ),
  table: ({ children }) => (
    <div className={styles.mdTableWrap}>
      <table className={styles.mdTable}>{children}</table>
    </div>
  ),
  h1: ({ children }) => <h4 className={styles.mdHeading}>{children}</h4>,
  h2: ({ children }) => <h4 className={styles.mdHeading}>{children}</h4>,
  h3: ({ children }) => <h4 className={styles.mdHeading}>{children}</h4>,
  h4: ({ children }) => <h4 className={styles.mdHeading}>{children}</h4>,
  h5: ({ children }) => <h5 className={styles.mdHeading}>{children}</h5>,
  h6: ({ children }) => <h5 className={styles.mdHeading}>{children}</h5>,
};

export function MarkdownText({ text, className = "" }: MarkdownTextProps) {
  return (
    <div className={cx(styles.markdownBody, className)}>
      <ReactMarkdown components={components} remarkPlugins={[remarkGfm]}>
        {text}
      </ReactMarkdown>
    </div>
  );
}
