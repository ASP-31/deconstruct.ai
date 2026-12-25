import Link from 'next/link';
import { ImportForms } from '@/components/import-forms';
import { Surface } from '@/components/ui/surface';

export default function HomePage() {
  return (
    <div className="min-h-screen bg-paper text-ink">
      <header className="sticky top-0 z-10 bg-paper px-10 py-9 sm:px-14">
        <div className="mx-auto flex max-w-canvas items-baseline justify-between">
          <span className="flex items-baseline gap-3">
            <span className="inline-grid h-8 w-8 place-items-center bg-ink text-lg italic text-paper">
              D
            </span>
            <span className="text-xl font-medium tracking-tight">Deconstruct.ai</span>
          </span>
          <Link href="/workspace" className="text-base font-medium text-muted transition-colors hover:text-accent">
            Workspace
          </Link>
        </div>
      </header>

      <main className="mx-auto grid max-w-canvas grid-cols-1 gap-16 px-10 pb-24 pt-6 sm:px-14 lg:grid-cols-12 lg:gap-16 lg:pt-12">
        <div className="lg:col-span-6">
          <h1 className="max-w-[16ch] text-6xl font-normal leading-[1.02] tracking-[-0.03em] xl:text-[5.5rem]">
            Understand <em className="font-normal text-accent">any</em> codebase.
          </h1>
          <p className="mt-7 max-w-md text-xl leading-relaxed text-muted">
            Import a ZIP or a public GitHub repository.
          </p>
          <div className="mt-11 max-w-xl">
            <ImportForms />
          </div>
        </div>

        <div className="lg:col-span-6" aria-hidden="true">
          <Surface tone="raised" padding="lg" className="p-9 sm:p-12">
            <p className="text-3xl font-semibold leading-snug tracking-tight">
              Where requests begin
            </p>
            <p className="mt-4 text-lg leading-relaxed text-ink/90">
              The upload route receives an archive, strips generated folders in the browser, and sends the remaining source to the analysis pipeline.
            </p>
            <p className="mt-5 text-sm font-medium text-accent">
              app/api/analyze/route.ts, lines 18–23
            </p>
            <div className="mt-5 overflow-x-auto bg-inset py-5 font-mono text-[13px] leading-6 text-ink [&>div]:whitespace-nowrap">
              <div className="flex gap-5 px-6">
                <span className="select-none text-muted">18</span>
                <span>export async function POST(request: Request) {'{'}</span>
              </div>
              <div className="flex gap-5 px-6">
                <span className="select-none text-muted">19</span>
                <span>{'  '}const form = await request.formData();</span>
              </div>
              <div className="flex gap-5 border-l-2 border-accent bg-insetStrong px-6">
                <span className="select-none text-muted">20</span>
                <span>{'  '}const file = form.get(&apos;file&apos;);</span>
              </div>
              <div className="flex gap-5 px-6">
                <span className="select-none text-muted">21</span>
                <span>{'  '}if (!file) return badRequest();</span>
              </div>
              <div className="flex gap-5 px-6">
                <span className="select-none text-muted">22</span>
                <span>{'  '}return analyze(file);</span>
              </div>
              <div className="flex gap-5 px-6">
                <span className="select-none text-muted">23</span>
                <span>{'}'}</span>
              </div>
            </div>

            <p className="mt-14 text-lg leading-relaxed text-ink/90">
              Every passage points to the lines that support it. Questions follow the reading, answered from the same source.
            </p>
          </Surface>
        </div>
      </main>
    </div>
  );
}
