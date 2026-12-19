export type NotificationTarget = { type: string; entityType: string | null; entityId: number | null };

export function notificationHref(item: NotificationTarget): string {
  const { type, entityType, entityId } = item;
  if (entityType !== "project" || entityId === null || !Number.isInteger(entityId) || entityId <= 0) return "/notifications";
  const projectHref = `/projects/${entityId}`;
  if (type.startsWith("task_")) return `${projectHref}?view=tasks`;
  switch (type) {
    case "recruitment":
    case "membership_invite":
    case "membership_removed":
    case "membership_role":
    case "owner":
    case "ownership":
      return `${projectHref}?view=members`;
    case "proposal":
    case "proposal_status":
    case "proposal_comment":
      return `${projectHref}?view=proposals`;
    case "vote":
      return `${projectHref}?view=votes`;
    case "lifecycle":
    case "project_edit":
    case "project_created":
      return `${projectHref}?view=overview`;
    case "discussion":
    case "content":
    case "project_content":
      return `${projectHref}?view=discussion`;
    default:
      return projectHref;
  }
}
