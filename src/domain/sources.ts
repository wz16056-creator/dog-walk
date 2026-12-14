import type { EvidenceGrade } from "./types"

export type Source = {
  id: string
  grade: EvidenceGrade
  title: string
  detail: string
}

export const GRADE_LABEL: Record<EvidenceGrade, string> = {
  study: "同行评议研究",
  guideline: "兽医指南",
  assumption: "日程假设",
}

export const SOURCES: Source[] = [
  {
    id: "pee-hour-per-month",
    grade: "guideline",
    title: "幼犬间隔大约等于月龄小时数",
    detail:
      "俄亥俄州立大学兽医医学中心 Meghan Herron 的幼犬行为指南、OSU Indoor Pet Initiative（材料改编自宾夕法尼亚大学行为门诊）和 VCA 如厕说明，都把幼犬可等待的时间写成大约每月龄 1 小时，最短约 1 小时。AKC 另有 16 周后按「月龄加 1 小时」的写法；日程采用更短的月龄小时数。",
  },
  {
    id: "pee-housetraining-hourly",
    grade: "guideline",
    title: "如厕训练期间大约每小时一次",
    detail:
      "OSU Herron 的训练期建议是人在家时大约每小时带出去一次。勾选正在如厕训练后，用这一条，不再用月龄小时数。",
  },
  {
    id: "pee-adult-4h",
    grade: "guideline",
    title: "成年大约每 4 小时一次外出机会",
    detail:
      "OSU Indoor Pet Initiative：能安排时，大约每 4 小时给成年狗一次外出机会。月龄小时数一旦达到 4，就停在这个间隔上，不按最大憋尿时间把间隔拉长。",
  },
  {
    id: "pee-overnight-8h",
    grade: "guideline",
    title: "成年夜间大约可以守到 8 小时",
    detail:
      "OSU Indoor Pet Initiative：成年狗可以合理憋到约 8 小时或更久，夜间不喝水时尿量会下降。晚上最后一档到早上第一档不超过 8 小时，就不加夜间出门；超过 8 小时就标成需要额外出门。",
  },
  {
    id: "pee-senior-overnight-4h",
    grade: "guideline",
    title: "老年夜间沿用白天的 4 小时上限",
    detail:
      "指南只说老年狗需要更频繁的排泄机会，没有给出另一个小时数。进入预期寿命最后 25% 之后，夜间等待改用白天的 4 小时上限。老年由 AAHA 2019 定义为预期寿命的最后 25%，不是固定的 8 岁。",
  },
  {
    id: "pee-physiology",
    grade: "study",
    title: "尿量和膀胱容量只作对照",
    detail:
      "Carl Osborne（dvm360, 2014）：健康成犬尿量约 20–40 ml/kg/天，超过约 45 ml/kg/天符合多尿。Porato 等（AJVR, 2021, 6 只雄性比格）：12 月龄膀胱容量约 10 ml/kg，24 月龄约 12.9 ml/kg。按这两个数，灌到测得容量往往要数小时到十余小时。日程不拿这个容量当出门间隔。",
  },
  {
    id: "male-marking",
    grade: "study",
    title: "公狗同一次散步里多次短暂停下",
    detail:
      "Atalan、Barr、Holt（Research in Veterinary Science, 1999）：10 分钟草地散步中，正常母狗 1–2 次尝试且都成功，正常公狗平均 6.9 次尝试。这不改变两次出门的间隔。",
  },
  {
    id: "water-after",
    grade: "guideline",
    title: "喝完水之后给一次撒尿机会",
    detail:
      "OSU、AKC、VCA 的如厕说明都把喝完水列为该带出去的时机，但没有统一的「喝完多少分钟」。记录里没有体积，喝水次数不改变小时间隔。",
  },
  {
    id: "poop-frequency",
    grade: "study",
    title: "健康成年犬一天大约排便 1–3 次",
    detail:
      "Stetina 等（Veterinary Dermatology, 2015）：314 只表面健康、至少 12 月龄的犬里，超过 96% 一天排便 1–3 次。日程据此安排大约 2 次拉屎机会。",
  },
  {
    id: "poop-post-meal-2h",
    grade: "study",
    title: "饭后前 2 小时是排便更集中的时段",
    detail:
      "Neurogastroenterology & Motility, 1993（DOI 10.1111/j.1365-2982.1993.tb00102.x）：实验室清醒犬在进食后结肠运动增强，33% 的排便发生在饭后前 2 小时，活动增高可持续 8–16 小时。日程把拉屎机会放进饭后 2 小时，不把某一个分钟数写成生理常数。",
  },
  {
    id: "meal-clock-assumption",
    grade: "assumption",
    title: "下一次吃饭沿用最近一天的钟点",
    detail: "用最近一个有吃饭记录的日期里的钟点，推算接下来 24 小时里的下一次。这是日程假设，不是消化研究。",
  },
  {
    id: "poop-no-meal",
    grade: "assumption",
    title: "没有吃饭记录时仍安排大约 2 次",
    detail: "没有吃饭钟点，就无法对齐饭后 2 小时。仍按一天大约 2 次，放在不同的空档里，不编造固定饭点。",
  },
  {
    id: "poop-priority",
    grade: "study",
    title: "最近 24 小时没有成功排便时优先确认",
    detail:
      "健康犬的排便次数研究里，一天 0 次落在常见范围之外。若过去 24 小时有遛狗记录、但没有一次记下排便，下一趟标成优先确认。这是观察提示，不是诊断。",
  },
  {
    id: "exercise-walks",
    grade: "guideline",
    title: "一天至少两次散步，拆开安排",
    detail: "PDSA：多数狗每天至少 1–2 次散步；几次短的，好过一次走完。",
  },
  {
    id: "exercise-high-energy",
    grade: "assumption",
    title: "精力偏高时多一次活动性外出",
    detail: "PDSA 写工作犬通常需要明显更多活动，但没有统一的加时公式。精力选偏高时，在两次之外再加一次，并写明这一点。",
  },
  {
    id: "exercise-no-minutes",
    grade: "guideline",
    title: "不写单次分钟数",
    detail:
      "PDSA 写明，用月龄折算每次步行时长的口诀没有科学证据。AAHA 2014 体重管理指南写明，理想运动方案缺乏证据；其中的短时起步步行只针对没有骨科限制的肥胖犬减重，不用于健康犬。",
  },
  {
    id: "puppy-soft-ground",
    grade: "study",
    title: "未满约 3 月龄：软地面、避免楼梯和强迫奔跑",
    detail:
      "Krontveit 等（American Journal of Veterinary Research, 2012，501 只纽芬兰、拉布拉多、兰波格、爱尔兰猎狼犬）：出生到 3 月龄每天爬楼梯与髋关节发育不良风险升高有关，同期在公园式、中等起伏地形的牵绳外活动与风险降低有关。作者建议这个月龄不要上楼梯，并在软地面户外活动。",
  },
  {
    id: "puppy-size-maturity",
    grade: "guideline",
    title: "骨骼成熟前避免剧烈强迫运动",
    detail:
      "VCA：幼犬骨骼成熟前不要长时间慢跑、爬山、跳跃和竞技敏捷。小型犬大约 6 个月出头，巨型犬接近 1 岁半。只有填写了预期成年体型，才加上对应年龄提醒。",
  },
  {
    id: "senior-exercise",
    grade: "guideline",
    title: "老年犬短、勤、熟悉路线",
    detail:
      "PDSA 老年犬运动说明：规律、温和、少食多餐式的短途，走熟悉的路，按狗自己的步伐。仍不指定分钟数。是否老年看 AAHA 2019：预期寿命的最后 25%。",
  },
  {
    id: "potty-dwell",
    grade: "guideline",
    title: "排泄地点停留 2–3 分钟",
    detail: "OSU Herron 的幼犬如厕训练：到了排泄地点给 2–3 分钟。这不是整趟散步的长度。",
  },
  {
    id: "merge-20",
    grade: "assumption",
    title: "相差不到 20 分钟合成一次",
    detail: "两条安排挤在 20 分钟以内就合成一次出门，避免时刻叠在一起。这是界面规则，不是生理常数。",
  },
  {
    id: "merge-window",
    grade: "assumption",
    title: "同一档空档合成一次出门",
    detail: "落在你填写的同一档空档里的撒尿、拉屎和散步合成一次出门，时间用这一档里较早的那个。",
  },
  {
    id: "pee-night-grace",
    grade: "assumption",
    title: "成年夜间空档不超过 9 小时就留到早上",
    detail:
      "成年、非老年的夜间可等待大约 8 小时。从当晚最后一档到早上第一档如果不超过 9 小时，不再加半夜出门，早上那一次注明夜里略长。明显更长的空档仍会加一次夜里出门。",
  },
  {
    id: "meal-rer",
    grade: "guideline",
    title: "休息能量大约是 70 × 体重公斤的 0.75 次方千卡",
    detail:
      "AAHA 2021 体重管理指南和 WSAVA 全球营养指南沿用 NRC：休息能量需求 RER ≈ 70 × BW^0.75 千卡/天。这是能量，不是某一种狗粮的克数。",
  },
  {
    id: "meal-mer",
    grade: "guideline",
    title: "维持量按年龄用休息能量乘系数",
    detail:
      "AAHA 2021：未绝育成年大约 1.6 × RER，绝育成年大约 1.4 × RER；4 月龄以下大约 3 × RER，4 月龄到成年大约 2 × RER。没有绝育信息时，成年给出 1.4–1.6 的范围。具体还要看体况和狗粮说明书。",
  },
  {
    id: "water-ml-kg",
    grade: "guideline",
    title: "健康成犬一天大约 50–60 毫升/公斤",
    detail:
      "默克兽医手册：犬的平均需水量大约 50–60 ml/kg/天。也可按代谢能大约每千卡 1 毫升对照。随时仍要有清水。幼犬、热天、生病时会更多，日程不另编公式。",
  },
  {
    id: "meals-per-day",
    grade: "guideline",
    title: "成年大约两顿，六月龄前大约三顿",
    detail:
      "WSAVA 和常见营养说明：成年犬通常一天至少两顿，不要一天只喂一顿大餐；生长中的幼犬一天喂得更勤，六月龄前按三顿排。这是顿数，钟点仍跟你的记录或空档走。",
  },
  {
    id: "meal-grams-from-label",
    grade: "guideline",
    title: "克数 = 需要的千卡 ÷ 这袋粮的代谢能",
    detail:
      "AAHA 和 WSAVA 给出的是能量需求。干粮或湿粮克数用这袋粮的代谢能（千卡/公斤或千卡/100克）来换算。包装写了代谢能就用包装上的数。",
  },
  {
    id: "meal-me-atwater",
    grade: "guideline",
    title: "包装没写代谢能时，用修正 Atwater 估算",
    detail:
      "AAFCO：氮自由提取物 NFE = 100 −（粗蛋白 + 粗脂肪 + 粗纤维 + 水分 + 粗灰分）。代谢能千卡/公斤 = [3.5 × 粗蛋白 + 8.5 × 粗脂肪 + 3.5 × NFE] × 10。这是按典型商品粮消化率取的平均系数。包装上的保证值是最低或最高，不是化验平均值，所以估出来的是估算，不是厂家实测。缺粗灰分就不估算。",
  },
  {
    id: "meal-on-window",
    grade: "assumption",
    title: "没有吃饭记录时，顿数对齐出门空档",
    detail: "没有记下过吃饭钟点，就把两顿或三顿放到当天较早和傍晚的空档里，不用固定的 8:00 或 18:00。",
  },
  {
    id: "snap-window",
    grade: "assumption",
    title: "理想时间挪到最近的空档端点",
    detail:
      "理想时间落在空档里就保持。落在外面，就挪到最近且仍在未来的那一端。若挪完会超过该条规则的时限，就保持理想时间，并标成需要额外出门。空档本身是你填的。",
  },
  {
    id: "slot-deferred",
    grade: "assumption",
    title: "这一档先不做，改到下一档",
    detail: "你标了这一档做不了之后，这件事改到下一个还能出门的空档。原来的理想时间留着，并写明间隔比原来长。",
  },
]

const BY_ID = new Map(SOURCES.map((source) => [source.id, source]))

export function sourceById(id: string): Source | undefined {
  return BY_ID.get(id)
}
