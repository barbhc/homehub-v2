import { useState } from "react"
import { IdentifyStep, type IdentifyData } from "@/components/smart-add/IdentifyStep"
import { PageContainer } from "@/components/layout"

const noop = () => {}

/** Item 9's two screens, live in the preview: taps and typing move it like the real page. */
export function LiveIdentify({ start, owned }: { start: IdentifyData; owned?: { display_name: string; category?: string }[] }) {
  const [data, setData] = useState(start)
  return (
    <PageContainer>
      <IdentifyStep mode="appliance" data={data} onDataChange={setData} onModeChange={noop} onConfirm={noop}
        onSaveWithoutManual={noop} isCreating={false} error={null} ownedItems={owned} />
    </PageContainer>
  )
}
