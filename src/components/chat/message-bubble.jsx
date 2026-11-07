import React, { lazy, Suspense } from "react";
import { CopyButton } from "../copy-button";
import { t } from "@/lib/i18n.js";
import { stamp } from "@/lib/session";
import { Button } from "../ui/button";

const MarkdownContent = lazy(() => import("./markdown-content"));

export const MessageContent = React.memo(function MessageContent({ text, fileContext }) {
  return (
    <div className="markdown-body">
      <Suspense fallback={<div style={{ whiteSpace: "pre-wrap" }}>{text}</div>}>
        <MarkdownContent text={text} fileContext={fileContext} />
      </Suspense>
    </div>
  );
});

export const MessageBubble = React.memo(function MessageBubble({
  role,
  text,
  time,
  fileContext,
  choices,
  choicesDisabled,
  onChoice,
}) {
  return (
    <article
      className={"message " + role + (role === "user" ? " user-bubble" : "")}
    >
      <div className="message-meta">
        <time>{stamp(time)}</time>
        <CopyButton url={text || ""} label={t("复制消息")} className="message-copy" />
      </div>
      <MessageContent text={text} fileContext={fileContext} />
      {!!choices?.length && (
        <div className="message-choices">
          {choices.map((choice, index) => (
            <Button key={index} variant="outline" size="sm"
              disabled={choicesDisabled || !onChoice}
              title={choice.message}
              onClick={() => onChoice(choice.message)}>
              {choice.label}
            </Button>
          ))}
        </div>
      )}
    </article>
  );
});
