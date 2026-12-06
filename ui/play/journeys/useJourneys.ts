// Journeys in Try it: recording, naming, keeping, deleting and playing back. The player owns
// the path (usePlayer); this holds what the person is doing with it.
import { useCallback, useState } from "react";
import { hasMoves, journeyOf, type Path, suggestName } from "../../../src/model/journey-record.js";
import type { Op } from "../../../src/model/op-types.js";
import type { DesignFile, Journey } from "../../../src/model/types.js";
import type { Player } from "../usePlayer.js";
import { useReplay } from "./useReplay.js";

export type Edit = (ops: readonly Op[], label: string) => string | undefined;

export function useJourneys(file: DesignFile, player: Player, edit: Edit | undefined) {
  const [open, setOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  // The path waiting for its name, and why the last save was refused.
  const [naming, setNaming] = useState<Path>();
  const [problem, setProblem] = useState<string>();
  const playback = useReplay(file, player.state, player.load);

  const record = useCallback(() => {
    playback.stop();
    player.recordFrom();
    setRecording(true);
    setOpen(true);
  }, [playback, player]);

  const stopRecording = useCallback(() => {
    setRecording(false);
    if (player.path && hasMoves(player.path)) setNaming(player.path);
  }, [player.path]);

  const save = useCallback(
    (name: string) => {
      if (!edit || !naming) return;
      const journey = journeyOf(file, naming, name);
      const refused = edit([{ op: "journey", ...journey }], "Save a journey");
      setProblem(refused);
      if (refused) return;
      setNaming(undefined);
      setOpen(true);
      // What was kept is no longer a path to save.
      player.recordFrom();
    },
    [edit, naming, file, player],
  );

  const remove = useCallback(
    (journey: Journey) => {
      if (playback.journey?.id === journey.id) playback.stop();
      edit?.([{ op: "remove_journey", id: journey.id }], "Delete a journey");
    },
    [edit, playback],
  );

  const play = useCallback(
    (journey: Journey) => {
      setRecording(false);
      playback.play(journey);
    },
    [playback],
  );

  return {
    open,
    setOpen,
    recording,
    record,
    stopRecording,
    naming,
    suggested: naming ? suggestName(file, naming) : "",
    problem,
    save,
    cancelNaming: () => {
      setNaming(undefined);
      setProblem(undefined);
    },
    saveLast: () => player.path && hasMoves(player.path) && setNaming(player.path),
    remove,
    play,
    playback,
    /** Playback leads: timers wait for it. */
    replaying: playback.replay?.status === "playing",
  };
}
