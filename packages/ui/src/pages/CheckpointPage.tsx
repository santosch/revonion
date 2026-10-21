import type { LayerId } from "@onion-review/schema";
import { ArrowRight, OctagonX, RotateCcw } from "lucide-react";
import { useState } from "react";
import { findAnswer, groupVisit, isAnswered, layerStatus } from "../model/answers";
import { LAYER_INFO, LAYERS } from "../model/review-model";
import { Button } from "../primitives/Button";
import { Eyebrow, Lead, PageTitle, SectionTitle } from "../primitives/Typography";
import { Page } from "../primitives/Page";
import { StopForm } from "../review/StopForm";
import { TriageDot } from "../review/tags";
import { useReview } from "../state/context";
import { plural } from "../util";

/**
 * The end of a layer: what's still open, then on to the next layer, or stop here because this
 * layer doesn't hold up (the onion's checkpoint).
 */
export function CheckpointPage({ layer }: { layer: LayerId }) {
  const { model, answers, setLayer, goToLayer, goToQuestion, goToGroup } = useReview();
  const [stopping, setStopping] = useState(false);
  const status = layerStatus(answers, layer);
  const info = LAYER_INFO[layer];
  const nextLayer = LAYERS[LAYERS.indexOf(layer) + 1];
  const open = model.questionsByLayer[layer].filter((q) => !isAnswered(findAnswer(answers, q.id)));
  const unseen = layer === "details" ? model.groups.filter((g) => !groupVisit(answers, g.id)) : [];
  const answeredStop = model.questionsByLayer[layer].some((q) =>
    q.options.some((o) => o.stopsReview && o.id === findAnswer(answers, q.id)?.optionId)
  );

  return (
    <Page>
      <header className="or:space-y-3">
        <Eyebrow>Layer {info.number} of 3 · checkpoint</Eyebrow>
        <PageTitle>
          {status?.state === "stopped" ? "You stopped the review here" : `Done with ${info.title.toLowerCase()}?`}
        </PageTitle>
        <Lead>
          {status?.state === "stopped"
            ? status.note || "The approach needs another look before the deeper layers."
            : open.length === 0 && unseen.length === 0
              ? "Everything on this layer is decided."
              : "You can go on and come back to what's open."}
        </Lead>
      </header>

      {open.length > 0 && (
        <section className="or:space-y-2">
          <SectionTitle>{plural(open.length, "open decision")}</SectionTitle>
          <ul className="or:divide-y or:divide-line or:border-y or:border-line">
            {open.map((q) => (
              <li key={q.id}>
                <button
                  type="button"
                  onClick={() => goToQuestion(q.id)}
                  className="or:w-full or:py-2.5 or:text-left or:hover:text-accent"
                >
                  {q.title}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {unseen.length > 0 && (
        <section className="or:space-y-2">
          <SectionTitle>{plural(unseen.length, "group")} not seen yet</SectionTitle>
          <ul className="or:divide-y or:divide-line or:border-y or:border-line">
            {unseen.map((g) => (
              <li key={g.id}>
                <button
                  type="button"
                  onClick={() => goToGroup(g.id, "details")}
                  className="or:flex or:w-full or:items-center or:gap-2.5 or:py-2.5 or:text-left or:hover:text-accent"
                >
                  <TriageDot triage={g.triage} />
                  {g.title}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {status?.state === "stopped" ? (
        <div className="or:flex or:flex-wrap or:gap-2">
          <Button
            variant="primary"
            onClick={() => goToLayer("summary")}
            icon={<ArrowRight className="or:size-4" aria-hidden />}
          >
            See the summary
          </Button>
          <Button
            variant="quiet"
            onClick={() => setLayer(layer, null)}
            icon={<RotateCcw className="or:size-4" aria-hidden />}
          >
            Resume the review
          </Button>
        </div>
      ) : stopping ? (
        <StopForm
          layer={layer}
          onCancel={() => setStopping(false)}
          onStop={(l, note) => {
            setLayer(l, "stopped", note || undefined);
            goToLayer("summary");
          }}
        />
      ) : (
        <div className="or:space-y-3">
          {answeredStop && (
            <p className="or:flex or:items-center or:gap-2 or:text-[13px] or:text-needs-text">
              <OctagonX className="or:size-4" aria-hidden /> One of your answers says the review should stop here.
            </p>
          )}
          <div className="or:flex or:flex-wrap or:items-center or:gap-3">
            <Button variant={answeredStop ? "danger" : "secondary"} onClick={() => setStopping(true)}>
              Stop the review here…
            </Button>
            <span className="or:text-[13px] or:text-muted">
              Or continue to {nextLayer ? LAYER_INFO[nextLayer].title.toLowerCase() : "the summary"} with the button
              below.
            </span>
          </div>
        </div>
      )}
    </Page>
  );
}
