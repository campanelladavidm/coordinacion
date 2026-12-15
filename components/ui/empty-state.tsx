export function EmptyState({ title, description, icon = "◇", onIconClick, iconActionLabel, loading = false }: { title: string; description?: string; icon?: string; onIconClick?: () => void; iconActionLabel?: string; loading?: boolean }) {
  const iconContent = onIconClick
    ? <button className="empty-state-icon empty-state-icon-action" type="button" aria-label={iconActionLabel ?? "Acción"} onClick={onIconClick}>{icon}</button>
    : <div className="empty-state-icon" aria-hidden="true">{icon}</div>;

  return <div className={`panel empty-state${loading ? " empty-state-loading" : ""}`} role={loading ? "status" : undefined}><div>{loading ? <span className="empty-state-spinner" aria-hidden="true" /> : iconContent}<h2 className="empty-state-title">{title}</h2>{description && <p className="empty-state-copy">{description}</p>}</div></div>;
}
