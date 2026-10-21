import { LAYER_INFO } from "../model/review-model";
import { Page } from "../primitives/Page";
import { SectionTitle } from "../primitives/Typography";
import { DecisionDeck } from "../review/DecisionDeck";
import { GroupCode } from "../review/GroupCode";
import { GroupHeader } from "../review/GroupHeader";
import { GroupOutline } from "../review/GroupOutline";
import { useReview } from "../state/context";

/**
 * One group on one layer. Layer 2 shows its shape, layer 3 its code; its decisions sit on top,
 * one at a time.
 */
export function GroupPage({ groupId, layer }: { groupId: string; layer: "architecture" | "details" }) {
  const { model, path, decisions } = useReview();
  const group = model.groupById.get(groupId);
  if (!group) return null;
  const groupSteps = path.filter((s) => s.kind === "group" && s.layer === layer);
  const number = groupSteps.findIndex((s) => s.kind === "group" && s.groupId === groupId) + 1;
  const eyebrow = `${LAYER_INFO[layer].title} · group ${number} of ${groupSteps.length}`;
  return (
    <Page width="wide">
      <div className="or:max-w-3xl">
        <GroupHeader group={group} eyebrow={eyebrow} />
      </div>
      {layer === "architecture" && (
        <section className="or:max-w-4xl or:space-y-3">
          <SectionTitle>Its shape</SectionTitle>
          <GroupOutline group={group} />
        </section>
      )}
      {decisions.length > 0 && (
        <div className="or:max-w-5xl">
          <DecisionDeck />
        </div>
      )}
      {layer === "details" && <GroupCode key={group.id} group={group} collapsed={decisions.length > 0} />}
    </Page>
  );
}
