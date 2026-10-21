import { LAYER_INFO } from "../model/review-model";
import { Markdown } from "../primitives/Markdown";
import { Page } from "../primitives/Page";
import { Eyebrow, Lead, PageTitle, SectionTitle } from "../primitives/Typography";
import { GroupList } from "../review/GroupList";
import { useReview } from "../state/context";

/** Layer 2, first page: dependencies and the groups whose shape we'll look at. */
export function ArchitectureIntro() {
  const { model } = useReview();
  const { architecture } = model.bundle.layers;
  return (
    <Page>
      <header className="or:space-y-3">
        <Eyebrow>Layer 2 of 3</Eyebrow>
        <PageTitle>{LAYER_INFO.architecture.title}</PageTitle>
        <Lead>{LAYER_INFO.architecture.purpose}</Lead>
      </header>
      <Markdown className="or:text-[15px] or:leading-relaxed">{architecture.explanation}</Markdown>
      {architecture.dependencyChanges.length > 0 && (
        <section className="or:space-y-3">
          <SectionTitle>Dependencies</SectionTitle>
          <table className="or:w-full or:text-[13px]">
            <tbody>
              {architecture.dependencyChanges.map((dep) => (
                <tr key={`${dep.ecosystem}:${dep.name}`} className="or:border-y or:border-line">
                  <td className="or:py-2 or:pr-4 or:font-mono or:font-medium">{dep.name}</td>
                  <td className="or:py-2 or:pr-4">
                    {dep.change}
                    {dep.from && ` from ${dep.from}`}
                    {dep.to && ` ${dep.from ? "to" : "at"} ${dep.to}`}
                  </td>
                  <td className="or:py-2 or:pr-4 or:text-muted">{dep.ecosystem}</td>
                  <td className="or:py-2 or:text-muted">{dep.license ?? "license unknown"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      <section className="or:space-y-3">
        <SectionTitle>The groups</SectionTitle>
        <GroupList layer="architecture" />
      </section>
    </Page>
  );
}
