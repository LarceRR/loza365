"use client";

import { AccountControl } from "../../components/account-control";
import { BrandLockup } from "../../components/brand-lockup";
import { useManagerWorkspace } from "./use-manager-workspace";
import { ManagerTicketQueue } from "./manager-ticket-queue";
import { ManagerTicketDetail } from "./manager-ticket-detail";
import styles from "./page.module.css";

export default function ManagerPage() {
  const {
    currentUser, signingOut, managerId, tickets, filter, setFilter, search, setSearch,
    selectedId, setSelectedId, detail, draft, setDraft, loading, sending, error,
    messagesEndRef, composerRef, signOut, visibleTickets, claimTicket, sendMessage,
    resolveTicket, handleComposerKeyDown,
  } = useManagerWorkspace();

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div className={styles.managerHeaderIdentity}>
          <BrandLockup descriptor="" />
        </div>
        {currentUser && (
          <AccountControl
            fullName={currentUser.fullName}
            role={currentUser.role}
            onSignOut={() => void signOut()}
            signingOut={signingOut}
          />
        )}
      </header>

      {error && <p className={styles.error} role="alert">{error}</p>}

      <div className={styles.workspace}>
        <ManagerTicketQueue
          tickets={tickets}
          visibleTickets={visibleTickets}
          loading={loading}
          filter={filter}
          onFilterChange={setFilter}
          search={search}
          onSearchChange={setSearch}
          selectedId={selectedId}
          onSelectTicket={setSelectedId}
        />
        <ManagerTicketDetail
          key={detail?.id ?? "empty"}
          detail={detail}
          managerId={managerId}
          messagesEndRef={messagesEndRef}
          draft={draft}
          sending={sending}
          composerRef={composerRef}
          onDraftChange={setDraft}
          onClaimTicket={() => void claimTicket()}
          onResolveTicket={() => void resolveTicket()}
          onSendMessage={sendMessage}
          onComposerKeyDown={handleComposerKeyDown}
        />
      </div>
    </main>
  );
}
