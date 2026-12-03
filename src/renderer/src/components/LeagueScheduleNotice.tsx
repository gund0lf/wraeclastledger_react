import { Alert, Stack, Text } from '@mantine/core';
import { endedMessage, scheduledEnd, scheduledLeague, scheduledSessionLeague, sharingPending, useLeagueSchedule } from '../utils/leagueSchedule';

export function LeagueScheduleNotice({ league, session = false, auto = false }: { league: string; session?: boolean; auto?: boolean }) {
  useLeagueSchedule();
  const next = auto ? scheduledLeague() : undefined;
  const lines: string[] = [];
  if (scheduledEnd(league)) {
    if (!session) lines.push(endedMessage(league));
    lines.push('You can keep tracking this session locally in ' + league + '.');
  }
  if (next === null) lines.push('Waiting for the next league to be confirmed. Your saved sessions are available.');
  if (next && scheduledSessionLeague()) lines.push('New sessions use ' + next + '.');
  const pending = sharingPending(league) && !scheduledEnd(league) ? league : next;
  if (pending && sharingPending(pending)) lines.push('Sharing for ' + pending + ' will open when this version supports its game rules.');
  return lines.length ? <Alert color="gray" role="status"><Stack gap={4}>{lines.map(line => <Text key={line} size="sm">{line}</Text>)}</Stack></Alert> : null;
}
