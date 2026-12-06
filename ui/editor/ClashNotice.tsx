// Another save changed what the person was changing: saving waits until they choose.
import { Button, ProblemNotice } from "@matter/ui";
import { nameList } from "../held/choices.js";

type Props = {
  readonly names: readonly string[];
  readonly onResolve: (way: "mine" | "theirs") => void;
};

export function ClashNotice({ names, onResolve }: Props) {
  const them = names.length > 1 ? "them" : "it";
  return (
    <section className="screens-clash" aria-label="Changed elsewhere">
      <ProblemNotice
        problem={{
          message: `${nameList(names)} changed elsewhere while you edited ${them}.`,
          guidance: "Saving waits until you choose.",
        }}
      />
      <span className="screens-clash-acts">
        <Button size="sm" onClick={() => onResolve("theirs")}>
          Take theirs
        </Button>
        <Button size="sm" variant="primary" onClick={() => onResolve("mine")}>
          Keep mine
        </Button>
      </span>
    </section>
  );
}
