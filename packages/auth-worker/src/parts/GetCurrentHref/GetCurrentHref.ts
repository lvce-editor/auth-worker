import { RendererWorker } from '@lvce-editor/rpc-registry'

export const getCurrentHref = async (): Promise<string> => {
  try {
    return await RendererWorker.invoke('Layout.getHref')
  } catch {
    // ignore
  }
  // location is missing outside browser and worker contexts, for example in Node.js
  const location = globalThis.location as WorkerLocation | undefined
  if (!location || typeof location.href !== 'string' || !location.href) {
    return ''
  }
  return location.href
}
