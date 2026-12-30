// A file's shared review: its pinned Version to play and comment on from any device paired
// with this Matter, a phone included. Nothing here edits the design. When a newer Version
// was kept since, one quiet line says so and Show the newest pins the review to it.
import {
  type PlaceProps,
  useCall,
  useLive,
  useMatterVariables,
  useWindowName,
} from "@matter/sdk/window";
import {
  ListState,
  SidebarLayout,
  useInHand,
  useSidebar,
  WindowActions,
  WindowDock,
} from "@matter/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Note } from "../../src/model/comments.js";
import { assetUrlIn } from "../../src/model/files.js";
import type { Step } from "../../src/model/routes.js";
import type { DesignFile } from "../../src/model/types.js";
import { newerKept, type VersionFacts } from "../../src/model/versions.js";
import { Library, Notes } from "../../src/service.js";
import { registerFonts } from "../art/fonts.js";
import type { BoardHandle } from "../editor/Board.js";
import { CommentsPanel } from "../editor/comments/CommentsPanel.js";
import { type NotesApi, useNotes } from "../editor/comments/useNotes.js";
import { useVersionDoc } from "../editor/versions/useVersionDoc.js";
import { modeFor } from "../held/choices.js";
import type { Alone } from "../phone/FullScreens.js";
import { FullStage } from "../phone/FullStage.js";
import { PhoneScreens } from "../phone/PhoneScreens.js";
import { Player } from "../play/Player.js";
import type { views } from "../views.js";
import { NewerKept } from "./NewerKept.js";

/** The newest Version kept since the review's: the list is read again as the file moves on. */
function useNewerKept(file: string, rev: number, fileRev: number) {
  const { run } = useCall(Library.versions);
  const [listed, setListed] = useState<readonly Pick<VersionFacts, "rev" | "kind">[]>([]);
  useEffect(() => {
    let live = true;
    if (fileRev > rev)
      void run({ file, offset: 0 }).then((done) => {
        if (live && done.ok) setListed(done.value.versions);
      });
    return () => {
      live = false;
    };
  }, [file, rev, fileRev, run]);
  return newerKept(listed, rev);
}

export function ReviewPlace({ params, client }: PlaceProps<typeof views, "review">) {
  const file = params.at;
  const { files, assets } = useLive(Library.files);
  const summary = files.find((item) => item.id === file);
  const notes = useNotes(summary ? file : undefined);
  const version = useVersionDoc(file, notes.review?.rev);
  useWindowName(summary ? `Review ${summary.title}` : "Review");
  useEffect(() => {
    void registerFonts();
  }, []);

  if (!summary) return <ListState>This design was deleted.</ListState>;
  if (!notes.loaded) return <ListState tone="loading">Opening…</ListState>;
  if (!notes.review) return <ListState>{summary.title} isn't shared for review.</ListState>;
  if (version.kind === "gone") return <ListState>That Version isn't kept any more.</ListState>;
  if (version.kind === "loading") return <ListState tone="loading">Opening…</ListState>;
  return (
    <Reviewing
      file={file}
      fileRev={summary.rev}
      rev={version.rev}
      doc={version.doc}
      notes={notes}
      assetUrl={assetUrlIn(version.doc, assets, (path) => client.fileUrl(path))}
      cropUrl={(id) => client.fileUrl(`${assets}/${id}.png`)}
    />
  );
}

type ReviewingProps = {
  readonly file: string;
  /** The file's revision now, so a Version kept since shows. */
  readonly fileRev: number;
  readonly rev: number;
  readonly doc: DesignFile;
  readonly notes: NotesApi;
  readonly assetUrl: (id: string) => string | undefined;
  readonly cropUrl: (id: string) => string;
};

function Reviewing({ file, fileRev, rev, doc, notes, assetUrl, cropUrl }: ReviewingProps) {
  const newer = useNewerKept(file, rev, fileRev);
  const share = useCall(Notes.share);
  const scheme = useMatterVariables()["color-scheme"];
  const mode = modeFor(doc.tokens.modes, scheme);
  // Going to a note plays from its step, its pins on show.
  const [at, setAt] = useState<PlayAt>({ key: 0 });
  const mine = useMemo(() => notes.notes.filter((note) => note.where.version <= rev), [notes, rev]);

  // In the hand its screens are the page, and playing fills the phone until Back.
  const inHand = useInHand();
  const [playing, setPlaying] = useState(false);
  const [alone, setAlone] = useState<Alone>();
  const page = useRef<Pick<BoardHandle, "goTo" | "inView">>(null);
  const play = (commenting: boolean) => {
    const screen = alone?.screen ?? page.current?.inView();
    setAt((now) => ({ key: now.key + 1, commenting, ...(screen && { step: { screen } }) }));
    setPlaying(true);
  };
  const go = (note: Note) => {
    setPlaying(true);
    setAt((now) => ({
      key: now.key + 1,
      n: note.n,
      step: { screen: note.where.screen, ...(note.where.state && { state: note.where.state }) },
    }));
  };

  return (
    <div className="screens-review" data-hand={inHand || undefined}>
      <SidebarLayout
        width={300}
        sidebar={
          <ReviewNotes
            notes={{ ...notes, notes: mine }}
            doc={doc}
            active={at.n}
            cropUrl={cropUrl}
            onGo={go}
          />
        }
      >
        <FullStage>
          <div className="screens-review-stage">
            {newer && (
              <NewerKept
                busy={share.busy}
                problem={share.problem}
                onShow={() => void share.run({ file, rev: newer.rev })}
              />
            )}
            {inHand && (
              <PhoneScreens
                ref={page}
                doc={doc}
                mode={mode}
                states={NO_STATES}
                assetUrl={assetUrl}
                alone={alone}
                onAlone={setAlone}
                covered={playing}
              />
            )}
            {inHand && !playing && (
              <>
                <WindowActions
                  actions={[{ label: "Comment", icon: "conversation", onSelect: () => play(true) }]}
                />
                <WindowDock
                  label="Design"
                  lead={{ label: "Try it", icon: "run", onSelect: () => play(false) }}
                />
              </>
            )}
            {(!inHand || playing) && (
              <Playing
                key={at.key}
                doc={doc}
                rev={rev}
                at={at}
                mode={mode}
                assetUrl={assetUrl}
                notes={{ ...notes, notes: mine }}
                onNote={(n) => setAt((now) => ({ ...now, n }))}
                {...(inHand && { onStop: () => setPlaying(false) })}
              />
            )}
          </div>
        </FullStage>
      </SidebarLayout>
    </div>
  );
}

/** Where the review plays from: a note's place (`n`), the screen in sight, or the start. */
type PlayAt = {
  readonly step?: Step;
  readonly key: number;
  readonly n?: number;
  readonly commenting?: boolean;
};

/** The review played. In the hand it fills the phone; a pin on it goes to its note among the
 * notes, and Back from a note's place goes there too. */
function Playing({
  doc,
  rev,
  at,
  mode,
  assetUrl,
  notes,
  onNote,
  onStop,
}: Pick<ReviewingProps, "doc" | "rev" | "assetUrl" | "notes"> & {
  readonly at: PlayAt;
  readonly mode: string;
  readonly onNote: (n: number) => void;
  /** Ends it, where it lies over the design. */
  readonly onStop?: () => void;
}) {
  const { showList } = useSidebar();
  const toNotes = () => {
    onStop?.();
    showList();
  };
  return (
    <div className="screens-review-play">
      <Player
        file={doc}
        at={at.step}
        mode={mode}
        assetUrl={assetUrl}
        variant="window"
        {...(onStop && { onStop: at.n === undefined ? onStop : toNotes })}
        comment={{
          key: notes.key,
          notes: notes.notes,
          active: at.n,
          startOn: at.n !== undefined || at.commenting === true,
          onOpen: (n) => {
            onNote(n);
            if (onStop) toNotes();
          },
          onPin: async (note) => {
            const done = await notes.pin({ ...note, version: rev, from: "review" });
            return "problem" in done ? done.problem : undefined;
          },
        }}
      />
    </div>
  );
}

const NO_STATES: Readonly<Record<string, string>> = {};

/** The notes beside the player; on a phone, the page Back leads to. */
function ReviewNotes(props: {
  readonly notes: NotesApi;
  readonly doc: DesignFile;
  readonly active?: number;
  readonly cropUrl: (id: string) => string;
  readonly onGo: (note: Note) => void;
}) {
  const sidebar = useSidebar();
  return (
    <>
      <WindowDock label="Notes" lead={{ label: "Show the design", onSelect: sidebar.picked }} />
      <CommentsPanel
        api={props.notes}
        doc={props.doc}
        active={props.active}
        cropUrl={props.cropUrl}
        onGo={(note) => {
          props.onGo(note);
          sidebar.picked();
        }}
        canRemove={(note) => note.by.kind === "person"}
        empty={
          props.notes.notes.length > 0
            ? "No open notes."
            : "No notes yet. Comment, then tap the design."
        }
      />
    </>
  );
}
