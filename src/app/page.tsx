import { DropZone } from "@/components/drop-zone";
import { QueuePreview } from "@/components/queue-preview";
import { SettingsBar } from "@/components/settings-bar";

export default function Home() {
  return (
    <main
      id="main"
      className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 px-4 py-8 sm:px-6"
    >
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">FitPix</h1>
        <p className="max-w-2xl text-muted-foreground">
          Compress images to a target file size. Everything runs in your browser, so your images
          never leave your device.
        </p>
      </div>
      <DropZone />
      <SettingsBar />
      <QueuePreview />
    </main>
  );
}
