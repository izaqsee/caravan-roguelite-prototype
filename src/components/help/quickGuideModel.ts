export type HelpTopicId = "expedition" | "battle" | "carriage" | "chain" | "debrief"

export interface HelpTopic {
  id: HelpTopicId
  titleKey: string
  bodyKeys: string[]
  visual: "route" | "battle" | "carriage" | "chain" | "loop"
}

export const QUICK_GUIDE_TOPICS: readonly HelpTopic[] = [
  {
    id: "expedition",
    titleKey: "guide.topic.expedition.title",
    bodyKeys: [
      "guide.topic.expedition.map",
      "guide.topic.expedition.build",
      "guide.topic.expedition.food",
      "guide.topic.expedition.danger",
    ],
    visual: "route",
  },
  {
    id: "battle",
    titleKey: "guide.topic.battle.title",
    bodyKeys: [
      "guide.topic.battle.auto",
      "guide.topic.battle.speed",
      "guide.topic.battle.step",
      "guide.topic.battle.mentalModel",
    ],
    visual: "battle",
  },
  {
    id: "carriage",
    titleKey: "guide.topic.carriage.title",
    bodyKeys: [
      "guide.topic.carriage.pair",
      "guide.topic.carriage.flow",
      "guide.topic.carriage.wait",
    ],
    visual: "carriage",
  },
  {
    id: "chain",
    titleKey: "guide.topic.chain.title",
    bodyKeys: [
      "guide.topic.chain.adjacent",
      "guide.topic.chain.two",
      "guide.topic.chain.three",
      "guide.topic.chain.four",
    ],
    visual: "chain",
  },
  {
    id: "debrief",
    titleKey: "guide.topic.debrief.title",
    bodyKeys: [
      "guide.topic.debrief.inspect",
      "guide.topic.debrief.metrics",
      "guide.topic.debrief.rebuild",
    ],
    visual: "loop",
  },
] as const

export function getGuideTopicIndex(topicId: HelpTopicId): number {
  const index = QUICK_GUIDE_TOPICS.findIndex((topic) => topic.id === topicId)
  return index < 0 ? 0 : index
}

export function clampGuidePageIndex(index: number): number {
  return Math.max(0, Math.min(QUICK_GUIDE_TOPICS.length - 1, Math.floor(index)))
}
