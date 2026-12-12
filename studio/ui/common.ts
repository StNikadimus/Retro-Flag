import { useStudio } from '../core/store';
import { kitTeamOf, playerUniform } from '../core/render';

/** Current selections resolved to objects, shared by the pages. */
export function useCurrent() {
  const s = useStudio();
  const p = s.project;
  const ui = s.ui;
  const template = p.templates.find((t) => t.id === ui.templateId) ?? p.templates[0] ?? null;
  const previewPlayer = p.players.find((x) => x.id === ui.previewPlayerId) ?? null;
  const player = p.players.find((x) => x.id === ui.playerId) ?? null;
  const team = p.teams.find((t) => t.id === ui.teamId) ?? p.teams[0] ?? null;
  const previewTeam = kitTeamOf(p, previewPlayer);
  const previewUniform = playerUniform(p, previewPlayer);
  return { s, p, ui, template, previewPlayer, player, team, previewTeam, previewUniform };
}

export const fullName = (pl: { firstName: string; lastName: string }) => `${pl.firstName} ${pl.lastName}`.trim();
