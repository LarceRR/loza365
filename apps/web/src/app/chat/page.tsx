"use client";

import { useChatWorkspace } from "./use-chat-workspace";
import { ChatHeader } from "./chat-header";
import { ChatMessages } from "./chat-messages";
import { ChatComposer } from "./chat-composer";
import styles from "./page.module.css";

export default function ChatPage() {
  const {
    conversation,
    currentUser,
    signingOut,
    draft,
    loading,
    sending,
    requestingManager,
    error,
    actingOnChange,
    connectionIssue,
    questionnaireSelections,
    composerRef,
    messagesEndRef,
    handleChangeAction,
    signOut,
    requestManager,
    sendText,
    sendMessage,
    handleQuestionnaireOption,
    submitQuestionnaire,
    handleComposerKeyDown,
    handleDraftChange,
  } = useChatWorkspace();

  return (
    <main className={styles.page}>
      <section className={styles.panel} aria-labelledby="chat-title">
        <ChatHeader
          conversation={conversation}
          currentUser={currentUser}
          signingOut={signingOut}
          requestingManager={requestingManager}
          loading={loading}
          sending={sending}
          connectionIssue={connectionIssue}
          onSignOut={() => void signOut()}
          onRequestManager={() => void requestManager()}
        />

        {error && <p className={styles.error} role="alert">{error}</p>}

        <ChatMessages
          conversation={conversation}
          loading={loading}
          sending={sending}
          questionnaireSelections={questionnaireSelections}
          actingOnChange={actingOnChange}
          messagesEndRef={messagesEndRef}
          onChangeAction={handleChangeAction}
          onQuestionnaireOption={handleQuestionnaireOption}
          onSubmitQuestionnaire={submitQuestionnaire}
          onSendText={sendText}
        />

        <ChatComposer
          conversation={conversation}
          draft={draft}
          loading={loading}
          sending={sending}
          composerRef={composerRef}
          onSubmit={sendMessage}
          onDraftChange={handleDraftChange}
          onKeyDown={handleComposerKeyDown}
        />
      </section>
    </main>
  );
}
