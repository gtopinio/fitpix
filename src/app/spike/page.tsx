import { SpikeRunner } from "@/components/spike-runner";

export default function SpikePage() {
  return (
    <main className="flex flex-1 flex-col px-6 py-12">
      <div className="mx-auto w-full max-w-2xl">
        <SpikeRunner />
      </div>
    </main>
  );
}
