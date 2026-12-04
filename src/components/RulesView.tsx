import { ArrowLeft } from 'lucide-react';

interface RulesViewProps {
  onBackToPlay: () => void;
  onOpenStudio: () => void;
}

export function RulesView({ onBackToPlay, onOpenStudio }: RulesViewProps) {
  return (
    <div className="mx-auto max-w-[920px] px-4 py-8 sm:px-6 sm:py-12">
      <div className="border-b border-[#D8DDD6] pb-6">
        <p className="text-xs font-medium text-[#56635C]">Table Guide</p>
        <h1 className="mt-1 font-display text-4xl font-bold tracking-tight text-[#18201C]">
          How to Play BlindRank
        </h1>
        <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-[#56635C]">
          One player takes the chair as the Prompt Giver and sends surprise things one by one.
          Everyone else must lock each prompt into a rank from #1 to #N without knowing what the
          Prompt Giver is going to send next.
        </p>
      </div>

      <div className="mt-8 grid gap-6 sm:grid-cols-2">
        <section className="rounded-2xl border border-[#D8DDD6] bg-white p-6">
          <h2 className="font-display text-lg font-bold text-[#18201C]">
            01. Set the Topic &amp; Prompt Giver
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[#56635C]">
            Open a Socket.IO room and share the 5-character code or invite link. In the lobby
            settings, the host types the Round Topic, picks which seated player is the Prompt Giver,
            and tunes slots (3–10), timer (Infinite by default, or 15s–60s), and Skip/Swap
            lifelines.
          </p>
        </section>

        <section className="rounded-2xl border border-[#D8DDD6] bg-white p-6">
          <h2 className="font-display text-lg font-bold text-[#18201C]">
            02. Type Live Prompts &amp; Chat
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[#56635C]">
            The Prompt Giver types anything into their live prompt bar—optionally attaching a note,
            emoji, photo, or a custom deck from Deck Studio—while everyone reacts in real-time room
            chat across the lobby, ranking, and reveal phases.
          </p>
        </section>

        <section className="rounded-2xl border border-[#D8DDD6] bg-white p-6">
          <h2 className="font-display text-lg font-bold text-[#18201C]">03. Rank Every Card Blind</h2>
          <p className="mt-2 text-sm leading-relaxed text-[#56635C]">
            As soon as a prompt drops onto the table, rankers click an open slot (or press number
            keys 1–9 and 0 for #10) to lock it in. Save #1 too early and you might regret it—hold it
            too long and you might get trapped on the final prompt.
          </p>
        </section>

        <section className="rounded-2xl border border-[#D8DDD6] bg-white p-6">
          <h2 className="font-display text-lg font-bold text-[#18201C]">
            04. Reveal &amp; Vote Together
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[#56635C]">
            Once every ranker fills their final slot, all boards flip open side by side. With 2 or
            more rankers, everyone (including the Prompt Giver) votes on the best board to crown the
            round winner, then rotates roles in the lobby for the next round.
          </p>
        </section>
      </div>

      <div className="mt-8 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={onBackToPlay}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#1B4D3E] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#143B2F]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Table
        </button>
        <button
          type="button"
          onClick={onOpenStudio}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#D8DDD6] bg-white px-5 py-2.5 text-sm font-medium text-[#18201C] hover:bg-[#F3F4F2]"
        >
          Open Deck Studio
        </button>
      </div>
    </div>
  );
}
