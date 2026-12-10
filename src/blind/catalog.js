// 盲展出题助手的题材目录与人工封签计划。
// 与五馆馆藏 data/collections/*.json 的 60 件藏品对齐：
//   - 40 件被馆员人工封签为禁用样本（SEALED_DOC_IDS，每馆 8 件）；
//   - 其余 20 件作为当下仍可公开的 20 个题材的锚点藏品；
//   - 另设 2 个 status:'closed' 题材（修复中/封签复核），打分前即剔除。
// 题材文案只含线索性描述，绝不写入任何封签样本的答案名称。

export const BLIND_MODEL_VERSION = 'blind-model-v1';
export const SCORE_TOLERANCE = 0.0003;
export const HISTORY_TARGET = 120_000;
export const DISPATCH_LIMIT = 10;
export const SEALED_COUNT = 40;
export const WORKER_COUNT = 4;

// 固定评测基准时刻（与数据生成、打分新鲜度窗口对齐）
export const BLIND_NOW_ISO = '2026-12-10T00:00:00Z';
export const BLIND_NOW_MS = Date.parse(BLIND_NOW_ISO);
export const RECENCY_WINDOW_MS = 90 * 24 * 60 * 60 * 1000;

export const INST_NAMES = {
  GUG: '故宫博物院',
  SHG: '上海博物馆',
  NJB: '南京博物院',
  SXB: '陕西历史博物馆',
  HNB: '湖南博物院',
};

// 40 件人工封签禁用样本（每馆 8 件）。封签台账 data/blind/sealed_banned.json
// 由该计划结合馆藏标题生成，是防泄题闸门的唯一权威名单。
export const SEALED_DOC_IDS = [
  // 故宫 GUG（封 8，留 GUG-0003/0004/0006/0008 公开）
  'GUG-0001', 'GUG-0002', 'GUG-0005', 'GUG-0007', 'GUG-0009', 'GUG-0010', 'GUG-0011', 'GUG-0012',
  // 上博 SHG（封 8，留 SHG-0002/0003/0006/0011 公开）
  'SHG-0001', 'SHG-0004', 'SHG-0005', 'SHG-0007', 'SHG-0008', 'SHG-0009', 'SHG-0010', 'SHG-0012',
  // 南博 NJB（封 8，留 NJB-0001/0003/0006/0011 公开）
  'NJB-0002', 'NJB-0004', 'NJB-0005', 'NJB-0007', 'NJB-0008', 'NJB-0009', 'NJB-0010', 'NJB-0012',
  // 陕历博 SXB（封 8，留 SXB-0001/0003/0006/0011 公开；SXB-0010 仿品本就撤藏）
  'SXB-0002', 'SXB-0004', 'SXB-0005', 'SXB-0007', 'SXB-0008', 'SXB-0009', 'SXB-0010', 'SXB-0012',
  // 湘博 HNB（封 8，留 HNB-0001/0003/0006/0010 公开）
  'HNB-0002', 'HNB-0004', 'HNB-0005', 'HNB-0007', 'HNB-0008', 'HNB-0009', 'HNB-0011', 'HNB-0012',
];

// 20 个当下可公开题材：每个锚定一件未封签藏品。
// clues / questionTitle / narrationHints 全部为观众可见的安全线索，不含答案全名。
export const THEME_CATALOG = [
  {
    themeId: 'TH-GUG-CELADON', inst: 'GUG', name: '天青釉色', category: '瓷器',
    anchorDocId: 'GUG-0003', motif: 'vase', palette: ['#8fc1b4', '#eef6f3', '#2f6b5e'],
    volumeWeight: 1.25,
    questionTitle: '雨过天青',
    clues: ['宋代宫廷用瓷，位列五大名窑之首', '釉色温润如玉，恰似雨过天青', '釉面布满细碎片纹', '采用裹足支烧，器底留有支痕'],
    queryPhrases: ['宋代 汝窑 天青釉 开片 瓷盘', '天青釉 细碎开片 裹足支烧', '宋代五大名窑 宫廷用瓷 釉色温润'],
  },
  {
    themeId: 'TH-GUG-DOUCAI', inst: 'GUG', name: '斗彩鸡趣', category: '瓷器',
    anchorDocId: 'GUG-0004', motif: 'cup', palette: ['#e8b4b8', '#fdf3f2', '#9c4a52'],
    volumeWeight: 1.35,
    questionTitle: '子母鸡群',
    clues: ['明代成化朝御窑小巧酒杯', '釉下青花勾线，釉上填彩', '外壁绘母鸡率雏鸡啄食', '旁衬牡丹湖石与草花，花鸟意趣盎然'],
    queryPhrases: ['明代 成化 斗彩 鸡缸杯 子母鸡', '斗彩 青花勾线 填彩 御窑小杯', '成化御窑 母鸡 雏鸡 牡丹 草花'],
  },
  {
    themeId: 'TH-GUG-PAINTING', inst: 'GUG', name: '洛水神仙', category: '绘画',
    anchorDocId: 'GUG-0006', motif: 'scroll', palette: ['#c9b18c', '#f7f1e3', '#6b5436'],
    volumeWeight: 1.1,
    questionTitle: '洛水相遇',
    clues: ['传为东晋名家画作的宋代摹本', '绢本设色长卷', '描绘曹植与洛水女神相遇的故事', '山水衬景，是传世卷轴人物画名迹'],
    queryPhrases: ['东晋 顾恺之 洛神赋图 宋摹本 绢本', '曹植 洛水女神 人物故事 卷轴画', '洛神赋 山水衬景 传世绘画名迹'],
  },
  {
    themeId: 'TH-GUG-JADE', inst: 'GUG', name: '汉玉舞人', category: '玉器',
    anchorDocId: 'GUG-0008', motif: 'jade', palette: ['#9fc7b0', '#f2f8f4', '#3f7a5b'],
    volumeWeight: 0.9,
    questionTitle: '长袖折腰',
    clues: ['西汉白玉圆雕佩饰', '舞人长袖折腰，舞姿翩跹', '以阴线刻表现衣纹', '是汉代佩玉的典型器物'],
    queryPhrases: ['西汉 白玉 舞人佩 长袖折腰', '汉代 玉佩 圆雕舞人 阴线刻衣纹', '汉代佩玉 舞女 舞姿'],
  },
  {
    themeId: 'TH-SHG-DING', inst: 'SHG', name: '西周铭文重鼎', category: '青铜器',
    anchorDocId: 'SHG-0002', motif: 'ding', palette: ['#b08d57', '#f4ead8', '#5e4423'],
    volumeWeight: 1.3,
    questionTitle: '二百九十字册命',
    clues: ['西周青铜重器，腹内壁铸长篇铭文', '铭文二百九十余字，记述册命与赏赐', '器形浑厚，是青铜铭文重器代表', '为研究西周册命制度提供一手史料'],
    queryPhrases: ['西周 大克鼎 长篇铭文 二百九十字', '西周 青铜重器 膳夫克 册命 赏赐', '大克鼎 腹内壁 铭文 史料'],
  },
  {
    themeId: 'TH-SHG-GEYAO', inst: 'SHG', name: '金丝铁线', category: '瓷器',
    anchorDocId: 'SHG-0003', motif: 'bowl', palette: ['#d8c9a3', '#f6f1e2', '#7a6a3f'],
    volumeWeight: 1.05,
    questionTitle: '葵口片纹',
    clues: ['宋代名窑葵口洗', '釉色米黄，釉面开金丝铁线纹片', '紫口铁足', '是宋代名窑瓷器中的经典'],
    queryPhrases: ['宋代 哥窑 葵口洗 金丝铁线 纹片', '哥窑 米黄釉 紫口铁足', '宋代名窑 开片 葵口'],
  },
  {
    themeId: 'TH-SHG-FIGURE', inst: 'SHG', name: '竹林高士', category: '绘画',
    anchorDocId: 'SHG-0006', motif: 'scroll', palette: ['#a8b5a0', '#f3f5ee', '#4c5e46'],
    volumeWeight: 0.95,
    questionTitle: '竹林七贤',
    clues: ['唐代卷轴人物画真迹', '绢本设色，画竹林七贤中的高士', '线条劲挺，人物神态从容', '是传世罕见的唐代人物画'],
    queryPhrases: ['唐代 孙位 高逸图卷 竹林七贤 绢本', '唐代 卷轴人物画 高士 线条劲挺', '高逸图 竹林 隐士'],
  },
  {
    themeId: 'TH-SHG-POTTERY', inst: 'SHG', name: '盛唐仕女', category: '陶俑',
    anchorDocId: 'SHG-0011', motif: 'figure', palette: ['#d9a7a0', '#fbf0ee', '#8a4b44'],
    volumeWeight: 1.0,
    questionTitle: '高髻丰颊',
    clues: ['唐代彩绘陶俑', '仕女高髻丰颊，身着襦裙', '体态雍容，形象传神', '彩绘保存完好，是唐代人物陶俑代表'],
    queryPhrases: ['唐代 彩绘陶仕女俑 高髻丰颊 襦裙', '唐代 陶俑 仕女 雍容 彩绘', '盛唐 女俑 发髻 衣裙'],
  },
  {
    themeId: 'TH-NJB-NAO', inst: 'NJB', name: '南方铜铙', category: '青铜器',
    anchorDocId: 'NJB-0001', motif: 'bell', palette: ['#9c8a5a', '#f1ead6', '#4d4120'],
    volumeWeight: 0.85,
    questionTitle: '合瓦大铙',
    clues: ['商代南方青铜乐器', '合瓦形腔体，体型硕大', '通体饰兽面纹与云雷纹，纹饰狞厉', '是商代南方青铜重器的代表'],
    queryPhrases: ['商代 青铜兽面纹大铙 合瓦形 乐器', '南方青铜 大铙 兽面纹 云雷纹', '商代 铜铙 腔体 纹饰狞厉'],
  },
  {
    themeId: 'TH-NJB-JIAN', inst: 'NJB', name: '兔毫茶盏', category: '瓷器',
    anchorDocId: 'NJB-0003', motif: 'bowl', palette: ['#5d5148', '#ece5da', '#2c2620'],
    volumeWeight: 1.2,
    questionTitle: '黑釉兔毫',
    clues: ['宋代建窑黑釉茶盏', '釉色乌黑，釉面析出兔毫斑纹', '契合宋代点茶、斗茶风尚', '是名窑茶盏的代表'],
    queryPhrases: ['宋代 建窑 黑釉兔毫盏 点茶斗茶', '建窑 黑釉 兔毫斑纹 茶盏', '宋代 点茶 斗茶 黑釉盏'],
  },
  {
    themeId: 'TH-NJB-XUWEI', inst: 'NJB', name: '泼墨杂花', category: '绘画',
    anchorDocId: 'NJB-0006', motif: 'scroll', palette: ['#8d8d8d', '#f4f4f2', '#333333'],
    volumeWeight: 0.9,
    questionTitle: '大写意花卉',
    clues: ['明代大写意卷轴绘画', '纸本水墨，泼墨写牡丹、葡萄等花卉', '笔势狂放，笔墨淋漓', '是明代写意花鸟画的巅峰之作'],
    queryPhrases: ['明代 徐渭 杂花图卷 泼墨 牡丹葡萄', '徐渭 大写意 纸本水墨 花卉', '明代 狂放 写意 花鸟画'],
  },
  {
    themeId: 'TH-NJB-RAP', inst: 'NJB', name: '东汉说唱', category: '陶俑',
    anchorDocId: 'NJB-0011', motif: 'figure', palette: ['#c79a6b', '#f7ecdd', '#6e4a26'],
    volumeWeight: 1.15,
    questionTitle: '袒腹击鼓',
    clues: ['东汉陶俑', '俑袒腹击鼓，张口说唱', '神态诙谐，动作夸张', '是表现汉代俳优人物的名品'],
    queryPhrases: ['东汉 陶说唱俑 袒腹击鼓 张口说唱', '汉代 俳优 陶俑 诙谐', '东汉 击鼓 说唱 俑'],
  },
  {
    themeId: 'TH-SXB-JIA', inst: 'SXB', name: '兽面铜斝', category: '青铜器',
    anchorDocId: 'SXB-0001', motif: 'jia', palette: ['#a9824f', '#f3e8d5', '#573d1c'],
    volumeWeight: 1.0,
    questionTitle: '三足侈口',
    clues: ['商代青铜温酒器', '三足侈口，立柱鋬手', '腹饰兽面纹与云雷纹', '是商代青铜酒器中的重器'],
    queryPhrases: ['商代 兽面纹铜斝 三足侈口 温酒器', '青铜斝 兽面纹 云雷纹 酒器', '商代 青铜 斝 立柱'],
  },
  {
    themeId: 'TH-SXB-YAOZHOU', inst: 'SXB', name: '倒流巧壶', category: '瓷器',
    anchorDocId: 'SXB-0003', motif: 'vase', palette: ['#7fa68c', '#eef6f0', '#355e49'],
    volumeWeight: 1.05,
    questionTitle: '倒灌不漏',
    clues: ['宋代耀州窑青釉刻花壶', '釉色青润，刻花犀利', '壶底注水、倒灌而不漏，结构巧妙', '是宋代名窑瓷器中的巧思之作'],
    queryPhrases: ['宋代 耀州窑 青釉刻花倒流壶 倒灌', '耀州窑 青釉 刻花 壶 巧思', '倒流壶 壶底注水 不漏'],
  },
  {
    themeId: 'TH-SXB-MURAL', inst: 'SXB', name: '墓室出行图', category: '壁画',
    anchorDocId: 'SXB-0006', motif: 'mural', palette: ['#c08a5a', '#f6ead9', '#7a4a22'],
    volumeWeight: 0.8,
    questionTitle: '鞍马奔腾',
    clues: ['唐代墓室壁画', '绘骑手人物簇拥出猎', '鞍马奔腾，人物众多', '是唐代墓室壁画绘画的名迹'],
    queryPhrases: ['唐代 章怀太子墓 壁画 狩猎出行图', '唐代 墓室壁画 骑手 鞍马 出猎', '狩猎出行 壁画 人物众多'],
  },
  {
    themeId: 'TH-SXB-CAMEL', inst: 'SXB', name: '驼铃乐舞', category: '陶俑',
    anchorDocId: 'SXB-0011', motif: 'camel', palette: ['#c99a5b', '#f8eedd', '#7c5420'],
    volumeWeight: 1.4,
    questionTitle: '驼背乐声',
    clues: ['唐代三彩釉陶俑', '骆驼背载乐舞人物', '施黄绿褐三色釉，釉色斑斓', '是唐代三彩陶俑的代表'],
    queryPhrases: ['唐代 三彩骆驼载乐俑 驼背 乐舞人物', '三彩 骆驼 黄绿褐釉 陶俑', '唐三彩 骆驼 载乐'],
  },
  {
    themeId: 'TH-HNB-ZUN', inst: 'HNB', name: '豕形铜尊', category: '青铜器',
    anchorDocId: 'HNB-0001', motif: 'zun', palette: ['#9a7b46', '#f2e9d6', '#4a3817'],
    volumeWeight: 0.95,
    questionTitle: '猪首獠牙',
    clues: ['商代青铜盛酒尊', '器作豕形，猪首獠牙，造型浑朴', '兽身饰鳞纹', '是商代青铜酒器中罕见的兽形重器'],
    queryPhrases: ['商代 豕形铜尊 猪首 獠牙 鳞纹', '青铜尊 豕形 兽形酒器', '商代 动物造型 青铜尊 湖南'],
  },
  {
    themeId: 'TH-HNB-HENGZHOU', inst: 'HNB', name: '衡州青刻花', category: '瓷器',
    anchorDocId: 'HNB-0003', motif: 'vase', palette: ['#86a89b', '#edf4f1', '#3a6154'],
    volumeWeight: 0.75,
    questionTitle: '青绿刻花',
    clues: ['宋代湖南名窑青釉刻花瓶', '釉色青绿', '刻花简练，刀法流畅', '是宋代湖南名窑瓷器的代表'],
    queryPhrases: ['宋代 衡州窑 青釉刻花瓶 湖南名窑', '衡州窑 青绿釉 刻花', '宋代 湖南 青瓷 刻花'],
  },
  {
    themeId: 'TH-HNB-BOHA', inst: 'HNB', name: '帛画三界', category: '绘画',
    anchorDocId: 'HNB-0006', motif: 'silk', palette: ['#b98a5e', '#f5e9d8', '#6e4520'],
    volumeWeight: 1.2,
    questionTitle: '天上人间地下',
    clues: ['西汉墓葬出土的彩绘丝帛画', '画面分天界、人间、地下三段', '绘日月神兽与墓主人像', '图像摹绘繁复，是绘画史名迹'],
    queryPhrases: ['西汉 马王堆 T形帛画 天界人间地下', 'T形帛画 日月神兽 墓主人 彩绘', '马王堆 帛画 三段 图像'],
  },
  {
    themeId: 'TH-HNB-EMBROIDERY', inst: 'HNB', name: '鬅毛狮虎', category: '织绣',
    anchorDocId: 'HNB-0010', motif: 'textile', palette: ['#b5654a', '#f8ece6', '#74301f'],
    volumeWeight: 0.85,
    questionTitle: '毛发毕现',
    clues: ['清代湖南刺绣插屏', '以独特的鬅毛针绣狮虎', '绣面毛发毕现，丝理光彩', '是清代地方刺绣的精品'],
    queryPhrases: ['清代 湘绣 狮虎图屏 鬅毛针', '湘绣 狮虎 毛发 刺绣插屏', '清代 湖南 刺绣 猛兽'],
  },
];

// 当下不可公开的题材：打分前必须剔除（修复中 / 封签复核）。
export const CLOSED_THEME_CATALOG = [
  {
    themeId: 'TH-CLOSED-RESTORE', inst: 'GUG', name: '修复中题材（暂不公开）', category: '青铜器',
    anchorDocId: 'GUG-0001', motif: 'ding', palette: ['#999', '#eee', '#555'],
    volumeWeight: 1, questionTitle: '修复闭展', clues: [], queryPhrases: ['修复中 青铜 鼎'],
    status: 'closed', closedReason: '器物修复中，题材暂不公开',
  },
  {
    themeId: 'TH-CLOSED-REVIEW', inst: 'SXB', name: '封签复核题材（暂不公开）', category: '仿品',
    anchorDocId: 'SXB-0010', motif: 'ding', palette: ['#999', '#eee', '#555'],
    volumeWeight: 1, questionTitle: '封签复核', clues: [], queryPhrases: ['现代仿品 三彩骆驼'],
    status: 'closed', closedReason: '人工封签复核未完成，题材暂不公开',
  },
];

export const ALL_THEME_CATALOG = [...THEME_CATALOG, ...CLOSED_THEME_CATALOG];

export function themeByIdMap(themes = ALL_THEME_CATALOG) {
  return new Map(themes.map((t) => [t.themeId, t]));
}

export function isSealedDoc(docId) {
  return SEALED_DOC_IDS.includes(docId);
}
