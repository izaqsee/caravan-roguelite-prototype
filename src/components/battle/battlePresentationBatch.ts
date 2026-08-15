export type ActorVisualLatch = {
  actorId: string
  side: "ally" | "enemy"
  displayCt: 0 | 1
}

export type NativePresentationCandidate = {
  key: string
  encounterId: number
  actorId: string
  actorSide: "ally" | "enemy"
  activationBatchId: number
  nativeBoundaryIndex: number
}

export type BattlePresentationBatch<T extends NativePresentationCandidate> = {
  key: string
  encounterId: number
  activationBatchId: number
  presentations: T[]
}

export function groupPresentationBatches<T extends NativePresentationCandidate>(
  scope: string,
  presentations: T[],
): BattlePresentationBatch<T>[] {
  const batches = new Map<string, BattlePresentationBatch<T>>()
  for (const presentation of presentations) {
    const batchIdentity = `${presentation.encounterId}:${presentation.activationBatchId}`
    const existing = batches.get(batchIdentity)
    if (existing) {
      existing.presentations.push(presentation)
      continue
    }
    batches.set(batchIdentity, {
      key: `${scope}:batch:${batchIdentity}`,
      encounterId: presentation.encounterId,
      activationBatchId: presentation.activationBatchId,
      presentations: [presentation],
    })
  }
  return [...batches.values()].map((batch) => ({
    ...batch,
    presentations: [...batch.presentations].sort((a, b) => a.nativeBoundaryIndex - b.nativeBoundaryIndex),
  }))
}

export function createBatchVisualLatches<T extends NativePresentationCandidate>(presentations: T[]): ActorVisualLatch[] {
  return presentations.map((presentation) => ({
    actorId: presentation.actorId,
    side: presentation.actorSide,
    displayCt: 1,
  }))
}

export function setLatchDisplayCt(
  latches: ActorVisualLatch[],
  actorId: string,
  displayCt: 0 | 1,
): ActorVisualLatch[] {
  return latches.map((latch) => (latch.actorId === actorId ? { ...latch, displayCt } : latch))
}
