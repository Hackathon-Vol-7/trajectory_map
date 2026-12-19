import { useCallback, useState } from 'react';
import TeamEntry from './features/team/TeamEntry';
import TeamCreate from './features/team/TeamCreate';
import TeamJoin from './features/team/TeamJoin';
import TeamRoom from './features/team/TeamRoom';
import PlanningMap from './features/planning/PlanningMap';
import CheckInMap from './features/checkin/CheckInMap';
import GameResult from './features/result/GameResult';
import ChallengeList from './features/challenge/ChallengeList';
import ChallengeDetail from './features/challenge/ChallengeDetail';

export default function TeamMapFlow({ user, repository, locationService, simulation, onExit, onComplete }) {
  const [route, setRoute] = useState('entry');
  const [team, setTeam] = useState(null);
  const [challenge, setChallenge] = useState(null);
  const [game, setGame] = useState(null);
  const [explainLocation, setExplainLocation] = useState(false);
  const [result, setResult] = useState(null);
  const [summary, setSummary] = useState(null);
  const chooseChallenge = useCallback(nextTeam => { setTeam(nextTeam); setRoute('challenges'); }, []);
  const challenges = useCallback(() => setRoute('challenges'), []);
  const showResult = useCallback(completedGame => {
    setResult({ game: completedGame, walkedPath: simulation?.getSnapshot().trail ?? null });
    setRoute('result');
  }, [simulation]);
  const entry = useCallback(() => setRoute('entry'), []);
  const room = useCallback(() => setRoute('room'), []);
  const joined = useCallback(next => { setTeam(next); setRoute('room'); }, []);
  function resume(nextGame, nextChallenge, nextTeam) {
    if (nextTeam) setTeam(nextTeam);
    if (nextGame) { setGame(nextGame); setExplainLocation(false); setRoute('checkin'); }
    else { setChallenge(nextChallenge); setRoute('planning'); }
  }
  if (route === 'create') return <TeamCreate user={user} repository={repository} onBack={entry} onCreated={joined} />;
  if (route === 'join') return <TeamJoin user={user} repository={repository} onBack={entry} onJoined={joined} />;
  if (route === 'room' && team) return <TeamRoom initialTeam={team} user={user} repository={repository} onBack={entry} onChooseChallenge={chooseChallenge} onResume={resume} />;
  if (route === 'challenges' && team) return <ChallengeList repository={repository} onBack={room} onSelect={next => { setSummary(next); setRoute('challenge'); }} />;
  if (route === 'challenge' && team && summary) return <ChallengeDetail key={summary.id} summary={summary} onBack={challenges} onPlan={next => resume(null, next, team)} />;
  if (route === 'planning' && team && challenge) return <PlanningMap team={team} user={user} challenge={challenge} repository={repository} locationService={locationService} onBack={room}
    onConfirmed={(next, explain) => { setGame(next); setExplainLocation(explain); setRoute('checkin'); }} />;
  if (route === 'checkin' && game) return <CheckInMap simulation={simulation} key={game.id} initialGame={game} team={team} user={user} repository={repository} locationService={locationService} onBack={room} onComplete={onComplete} onShowResult={showResult} explainLocation={explainLocation} />;
  if (route === 'result' && result && team) return <GameResult game={result.game} team={team} repository={repository} walkedPath={result.walkedPath} onBack={room} />;
  return <TeamEntry onCreate={() => setRoute('create')} onJoin={() => setRoute('join')} onExit={onExit} />;
}
