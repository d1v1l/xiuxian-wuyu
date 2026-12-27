// 英文界面包：?lang=en 或浏览器语言为英文时启用；中文环境零影响
// 原理：精确短语表 → 正则规则 → 术语表（长词优先）→ 标点归一；MutationObserver 自动翻译后续 DOM
const qp = new URLSearchParams(location.search);
export const LANG = (() => {
  const q = qp.get('lang');
  if (q === 'en' || q === 'zh') { try { localStorage.setItem('xx_lang', q); } catch {} return q; }
  try { const s = localStorage.getItem('xx_lang'); if (s === 'en' || s === 'zh') return s; } catch {}
  return /^en/i.test(navigator.language || '') ? 'en' : 'zh';
})();
export const isEN = LANG === 'en';

const DICT = {
  // 标题 / meta / 登录页
  '修仙五域 · 3D 实时联机修仙爽游': 'XiuXian Wuyu · 3D Online Cultivation RPG',
  '打怪爆装备、开箱抽词缀、渡劫三选一悟道、灵宠法器全养成，自动战斗一键开玩。': 'Loot random-affix gear, open chests, survive tribulations, pick 1 of 3 Dao upgrades. Auto-battle, one click to play.',
  '打怪爆装备、开箱抽词缀、渡劫三选一悟道，打开就能玩。': 'Loot, tribulate, choose your Dao path. Open and play.',
  '修仙五域 · 3D': 'XiuXian Wuyu · 3D',
  '原创程序化 3D 建模 · 零外部素材 · 实时联机 · 自动存档': 'Original procedural 3D · zero external assets · online · auto-save',
  '道友': 'Cultivator',
  '道号': 'Name',
  '踏入修仙界': 'Enter the Cultivation World',
  '左摇杆 / WASD 移动 · 自动战斗默认开启 · 大境突破三选一悟道 · 离线也有收益': 'WASD / left joystick to move · auto-battle on by default · choose 1 of 3 Dao upgrades at realm breakthrough · offline gains',
  '适龄提示 12+ · 本游戏无付费内容 · 健康游戏忠告：抵制不良游戏，拒绝盗版游戏': 'Rated 12+ · no paid content · Healthy Gaming: reject bad games, refuse piracy',
  '原创 3D 程序化建模 · 无第三方模型与贴图 · 服务端权威结算': 'Procedural 3D · no third-party models/textures · server-authoritative',
  '建议横屏体验 · 旋转设备或拉宽窗口': 'Best in landscape · rotate device or widen window',
  '快速上手': 'Quick Start',
  '① 左下摇杆 / WASD 移动，角色会自动攻击最近的怪。': '① Move with WASD / left joystick. Your character auto-attacks nearby mobs.',
  '② 靠近宝箱自动开，装备带随机词缀，打开「背包 · 养成」一键穿最强。': '② Walk over chests to open them — gear rolls random affixes. Open “Bag · Growth” → equip best in one click.',
  '③ 经验攒满会自动升小境界；到第 9 层点角色面板的「渡劫」突破大境，之后三选一悟道改流派。': '③ EXP auto-advances minor levels. At Lv.9 hit “Tribulate” on the HUD to break through, then pick 1 of 3 Dao upgrades.',
  '知道了，开始修仙': 'Got it — let’s cultivate',
  '悟 道 · 三 选 一': 'DAO · CHOOSE ONE',
  '大境突破，天道降下三道机缘，择其一永世受用': 'Realm breakthrough — heaven offers three boons. Choose one for good.',
  '闭 关 所 得': 'OFFLINE GAINS',
  '领取': 'Claim',
  '双倍领取（广告位）': 'Double (ad slot)',
  '道陨身死': 'You Have Fallen',
  '用复活丹复活': 'Revive with Pill',
  '回城复活': 'Return to Town',
  '不掉落装备 · 8 秒后自动回城': 'No gear loss · auto-return in 8s',
  '自动战斗: 开': 'Auto-battle: ON',
  '自动战斗: 关': 'Auto-battle: OFF',
  '音效: 开': 'SFX: ON',
  '音效: 关': 'SFX: OFF',
  '自动战斗': 'Auto-battle',
  '音效': 'SFX',
  '普攻': 'Attack',
  '空格': 'Space',
  '裂空斩': 'Skyrend Slash',
  '旋风斩': 'Whirlwind',
  '万剑归宗': 'Myriad Swords',
  '丹药': 'Elixir',
  '法器': 'Artifact',
  '抓宠': 'Capture',
  '宠物': 'Pet',
  '地图': 'Map',
  '任务': 'Quests',
  '渡劫': 'Tribulate',
  '背包 · 养成': 'Bag · Growth',
  // 职业说明
  '剑修': 'Sword Cultivator', '法修': 'Mage', '石修': 'Stone Body', '团修': 'Support',
  '近战爆发 · 剑类武器 · 攻 1.15 / 防 1.0': 'Melee burst · swords · ATK 1.15 / DEF 1.0',
  '远程法术 · 射程最远 · 攻 1.20 / 防 0.9': 'Ranged caster · longest range · ATK 1.20 / DEF 0.9',
  '重甲肉盾 · 血厚防高 · 攻 0.85 / 防 1.4': 'Heavy tank · high HP/DEF · ATK 0.85 / DEF 1.4',
  '辅助增益 · 300px 内全员攻防 +15%': 'Support aura · allies within 300px gain +15% ATK/DEF',
  // 提示 / 状态
  '存档已恢复，继续修行': 'Save restored — continue your cultivation',
  '连接断开，正在重连…': 'Connection lost, reconnecting…',
  '检测到本地存档 · 进入后自动恢复上次境界、装备与背包': 'Local save found · your realm, gear and bag will be restored on entry',
  '今日任务已清': 'All daily quests done',
  '点击「任务」领取奖励': 'Open “Quests” to claim rewards',
  '暂无装备，开宝箱或商店购买': 'No gear yet — open chests or visit the shop',
  '暂无排行数据': 'No ranking data yet',
  '暂无词缀，开箱获取带词缀的装备': 'No affixes yet — loot affixed gear from chests',
  '全部': 'All',
  '装备': 'Gear',
  '当前': 'Current',
  '进入': 'Enter',
  '主域': 'Main', '劫境': 'Trial', '秘境': 'Secret',
  '日常': 'Daily', '月常': 'Monthly',
  '已领': 'Claimed',
  '进行中': 'In progress',
  '未成套': 'No set bonus',
  '空': 'Empty',
  '无': 'None',
  '在线': 'Online',
  '怪': 'Mobs',
  '宝箱': 'Chests',
  '灵石': 'Spirit Stones',
  '升级石': 'Upgrade Stones',
  '材料': 'Material',
  '吞噬': 'Devour',
  // 炼丹 / 商店 / 背包
  '当前境界丹药': 'Elixir for current realm',
  '回收材料': 'Sell materials',
  '全部卖出': 'Sell all',
  '购买': 'Buy',
  '随机装备': 'Random gear',
  '复活丹': 'Revive Pill',
  '炼丹成功：': 'Alchemy success: ',
  '购买成功': 'Purchased',
  '兑换灵石': 'Sold for Spirit Stones',
  '背包与养成': 'Bag & Growth',
  '装备与套装': 'Gear & Sets',
  '炼丹炉': 'Alchemy Furnace',
  '灵石商店': 'Spirit Stone Shop',
  '日常 / 月常': 'Daily / Monthly',
  '五域导航': 'World Map',
  '全服排行': 'Global Ranking',
  '刷新排行': 'Refresh ranking',
  '一键领取全部已完成': 'Claim all completed',
  '一键全升': 'Upgrade all',
  '一键穿戴最强': 'Equip best gear',
  '套装光效': 'Set glow',
  '已穿戴': 'Equipped',
  '背包装备（点击穿戴）': 'Bag gear (click to equip)',
  '穿戴': 'Equip',
  '升级': 'Upgrade',
  '炼制': 'Craft',
  '服用': 'Use',
  '词缀总览（来自已穿戴装备）': 'Affix totals (from equipped gear)',
  '法器三形态（CD 10s，消耗材料升层）': 'Artifact forms (CD 10s, spend materials to level)',
  '伤害×1.5': 'DMG ×1.5',
  '回血35%': 'Heal 35%',
  '经验×2': 'EXP ×2',
  '一键操作': 'Quick actions',
  '卖1个': 'Sell 1',
  '预存': 'Stash',
  '本命法器': 'Artifact',
  '御剑外放': 'Sword Flight',
  '宠物出战（+10% 属性）': 'Pet active (+10% stats)',
  '宠物休整': 'Pet resting',
  '出战': 'Active',
  '休整': 'Resting',
  '战力': 'Power',
  '境界精进': 'Realm advanced',
  '突破！': 'Breakthrough! ',
  '你被 ': 'You were slain by ',
  ' 击倒，即将回城复活': ' — returning to town…',
  '复活丹生效，重归道途': 'Revive pill used — back on the path',
  '收回': 'Recall',
  '收宠': 'Pet',
  '横扫千军': 'Sweeping Army',
  '无人能挡': 'Unstoppable',
  '万夫莫敌': 'Invincible',
  '绝尘': 'Peerless',
  // 渡劫 / 开箱 / 播报
  '渡劫成功': 'Tribulation succeeded',
  '渡劫失败': 'Tribulation failed',
  '渡劫成功！': 'Tribulation succeeded!',
  '晋升': 'promoted to',
  '扣本境进度': 'progress lost',
  '道天雷': 'lightning bolts',
  '【神品降世】': '[DIVINE DROP] ',
  '天地异动，道友留意！': 'Heaven and earth stir — stay alert!',
  '降临，道友速往！': ' has descended — head there now!',
  '灵兽': 'Spirit Beast',
  '妖兽': 'Beast',
  '妖王': 'Beast King',
  '装备': 'Gear',
  // 任务名 / 地图名 / 活动名
  '斩妖除魔': 'Slay Demons', '开启灵匣': 'Open Chests', '每日渡劫': 'Daily Tribulation', '炼丹修行': 'Alchemy Practice',
  '月度伏妖': 'Monthly Slay', '月度飞升': 'Monthly Ascend', '灵兽结缘': 'Pet Bond', '淬炼法宝': 'Artifact Refining',
  '原始丛林': 'Primal Jungle', '荒古大漠': 'Ancient Desert', '归墟沧海': 'Fallen Sea', '万仞灵山': 'Myriad Peaks',
  '云海仙界': 'Cloudsea Immortal', '灵气复苏都市': 'Spirit City', '末日劫境': 'Doom Trial', '升石秘境': 'Upgrade Secret Realm',
  '天降宝箱': 'Sky Chests', '妖潮爆发': 'Beast Horde', '灵泉降临': 'Spirit Spring', '天地异象': 'Aura Phenomenon',
  // 悟道词条
  '剑心通明': 'Sword Heart', '天眼': 'Sky Eye', '破军': 'Warlord', '血饮': 'Bloodbath', '御风': 'Windrider',
  '通玄': 'Mystic', '悟性': 'Insight', '金刚': 'Vajra', '磐石': 'Bedrock', '横扫': 'Sweep', '分身': 'Split Image', '剑意': 'Sword Intent',
  '攻击 +12%': 'ATK +12%', '暴击率 +6%': 'Crit Rate +6%', '暴击伤害 +35%': 'Crit DMG +35%', '吸血 +3%': 'Lifesteal +3%',
  '移速 +10%': 'Move Speed +10%', '技能冷却 -12%': 'Skill CD -12%', '经验获取 +15%': 'EXP Gain +15%', '生命上限 +15%': 'Max HP +15%',
  '防御 +15%': 'DEF +15%', '技能范围 +20%': 'Skill AoE +20%', '普攻额外命中 1 目标': 'Basic attack hits +1 target', '大招冷却 -20%': 'Ultimate CD -20%',
  // 品级 / 装备档位
  '凡品': 'Common', '灵品': 'Spirit', '宝品': 'Rare', '仙品': 'Immortal', '神品': 'Divine',
  '低级': 'Low', '中级': 'Mid', '高级': 'High', '顶级': 'Top', '仙级': 'Immortal', '终极': 'Ultimate',
  // 部位 / 武器
  '头冠': 'Crown', '肩甲': 'Pauldron', '法袍': 'Robe', '战靴': 'Boots', '兵器': 'Weapon',
  '剑': 'Sword', '刀': 'Blade', '枪': 'Spear', '棍': 'Staff', '法杖': 'Wand',
  // 丹药名
  '攻元丹': 'ATK Elixir', '御甲丹': 'DEF Elixir', '悟道丹': 'EXP Elixir', '疾风丹': 'Speed Elixir', '跃阶丹': 'Rank Elixir',
  // 怪物名（服务端拼接部分）
  '天将': 'Heavenly General', '沙王': 'Sand King', '尸王': 'Corpse King', '山君': 'Mountain Lord',
  '渊蛟王': 'Abyss Serpent King', '异变体': 'Mutant', '木妖王': 'Treant King', '晶兽王': 'Crystal Beast King',
  // 服务端报错
  '灵石不足': 'Not enough Spirit Stones',
  '未知丹药': 'Unknown elixir',
  '未知商品': 'Unknown item',
  '本命灵宠': 'Spirit Pet',
  '没有复活丹': 'No Revive Pill',
  '法器冷却中': 'Artifact on cooldown',
  '已达混沌九层': 'Already at Chaos Lv.9',
  '已达 +10': 'Already +10',
  '该槽位无装备': 'Nothing equipped in this slot',
  '天地归于清明。': 'The world returns to calm.',
  '背包中无此装备': 'That gear is not in your bag',
  '附近没有可抓宠物': 'No capturable pets nearby',
  '没有可兑换的材料': 'Nothing to sell',
  '经验不足，无法渡劫': 'Not enough EXP to tribulate',
  '没有可选的悟道词条': 'No Dao upgrade available',
  '没有可领取的离线收益': 'No offline gains to claim',
  '背包里没有更强的装备': 'No stronger gear in your bag',
  '死亡状态无法服用丹药': 'Cannot use elixirs while dead',
  '装备档位高于当前境界': 'Gear tier is above your realm',
  '复活丹仅在死亡时可用': 'Revive Pill only works when dead',
  '暂无可领取的任务奖励': 'No quest rewards to claim',
  '宝箱不在附近或不属于你': 'Chest is not nearby or not yours',
  '还没有灵宠，先去野外抓取': 'No pet yet — capture one in the wild',
  '宠物血量需降至三分之一以下': 'Lower the pet’s HP below 1/3 first',
  '只能抓不高于自身境界的宠物': 'You can only capture pets at or below your realm',
  '升级石不足（升石秘境掉落）': 'Not enough Upgrade Stones (drop in Upgrade Secret Realm)',
  '没有当前境界的该丹药，先炼制': 'You don’t have this elixir — craft it first',
  '小境界自动突破，仅大境圆满需渡劫': 'Minor levels auto-advance; only big-realm breakthroughs need tribulation',
  '无可用升级石或装备均已达 +10': 'No Upgrade Stones, or all gear is already +10',
  '已领悟': 'learned',
  '尚未领悟': 'Not learned yet',
  '层': ' Lv.',
  '您': 'you',
};

// 正则规则（在术语表之前执行）
const RULES = [
  [/第\s*(\d+)\s*层/g, 'Tier $1 '],
  [/([^\s·，。]+?)(\d+)\s*层/g, (m, a, b) => a + ' Lv.' + b],
  [/在线\s*(\d+)\s*·\s*怪\s*(\d+)\s*·\s*宝箱\s*(\d+)\s*·\s*灵石\s*(\d+)/g, 'Online $1 · Mobs $2 · Chests $3 · Stones $4'],
  [/在线\s*(\d+)/g, 'Online $1'],
  [/HP\s*([\d.]+[MK]?)\/([\d.]+[MK]?)\s*·\s*经验\s*([\d.]+[MK]?)\/([\d.]+[MK]?)\s*·\s*灵石\s*(\d+)\s*·\s*升级石\s*(\d+)/g,
    'HP $1/$2 · EXP $3/$4 · Stones $5 · UpStones $6'],
  [/(\d+)\s*层/g, 'Lv.$1'],
  [/需\s*(\d+)\s*材料/g, 'needs $1 materials'],
  [/库存\s*(\d+)/g, 'have $1'],
  [/连杀\s*×\s*(\d+)/g, 'Combo ×$1'],
  [/战力\s*\+?([\d.]+[MK]?)/g, 'Power +$1'],
  [/渡劫成功（(\d+)%）·\s*晋升\s*(.+)$/g, 'Tribulation succeeded ($1%) · promoted to $2'],
  [/渡劫失败（(\d+)%\s*·\s*(\d+)道天雷）·\s*扣本境进度\s*(\d+)%/g, 'Tribulation failed ($1% · $2 bolts) · progress -$3%'],
  [/开箱：/g, 'Chest: '],
  [/领悟：/g, 'Learned: '],
  [/闭关\s*(\d+)\s*分钟，收获：/g, 'Offline $1 min — gains:'],
  [/神识\s*\+\s*/g, 'EXP +'],
  [/经验\s*\+\s*/g, 'EXP +'],
  [/([\u4e00-\u9fff]+)材料/g, '$1 materials'],
  [/([\u4e00-\u9fff]+)小石头/g, '$1 Stone'],
  [/（双倍）/g, ' (2x)'],
  [/（休整）/g, ' (resting)'],
  [/（出战 \+10%）/g, ' (active +10%)'],
  [/(\d+)\s*件更强装备/g, '$1 stronger gear'],
  [/升至 \+(\d+)/g, 'to +$1'],
  [/\/\s*(\d+)\s*个/g, '/$1'],
  [/经验 \+/g, 'EXP +'],
];

const TERMS = [
  // 境界（长词优先自动排序）
  ['炼气', 'Qi Refining'], ['筑基', 'Foundation'], ['结丹', 'Golden Core'], ['元婴', 'Nascent Soul'], ['化神', 'Soul Formation'],
  ['炼虚', 'Void Refinement'], ['合体', 'Body Integration'], ['大乘', 'Mahayana'], ['渡劫', 'Tribulation'], ['散仙', 'Wandering Immortal'],
  ['真仙', 'True Immortal'], ['金仙', 'Golden Immortal'], ['太乙境', 'Taiyi'], ['大罗境', 'Daluo'], ['道祖境', 'Dao Ancestor'],
  ['圣人', 'Sage'], ['鸿蒙', 'Primordial'], ['混沌', 'Chaos'],
  // 通用词
  ['暴击伤害', 'Crit DMG'], ['暴击率', 'Crit Rate'], ['暴击', 'CRIT'], ['暴伤', 'Crit DMG'],
  ['冷却缩减', 'Cooldown'], ['经验获取', 'EXP Gain'], ['生命上限', 'Max HP'], ['技能冷却', 'Skill CD'], ['技能范围', 'Skill AoE'],
  ['大招冷却', 'Ult CD'], ['移速', 'Move Speed'], ['吸血', 'Lifesteal'], ['经验', 'EXP'],
  ['升级石', 'Upgrade Stones'], ['灵石', 'Spirit Stones'], ['复活丹', 'Revive Pill'], ['小石头', 'Stone'],
  ['悟道', 'Dao'], ['突破', 'Breakthrough'], ['境界', 'Realm'], ['战力', 'Power'],
  ['连杀', 'Combo'], ['暴击', 'CRIT'], ['伤害', 'DMG'], ['攻击', 'ATK'], ['防御', 'DEF'],
  ['道陨身死', 'You Have Fallen'], ['复活', 'Revive'], ['回城', 'Return'],
  ['领取', 'Claim'], ['已领', 'Claimed'], ['进行中', 'In progress'], ['刷新', 'Refresh'],
  ['穿戴', 'Equip'], ['升级', 'Upgrade'], ['炼制', 'Craft'], ['服用', 'Use'],
  ['进入', 'Enter'], ['当前', 'Current'], ['在线', 'Online'], ['暂无', 'No'],
  ['宠物', 'Pet'], ['灵宠', 'Spirit Pet'], ['法器', 'Artifact'], ['丹药', 'Elixir'], ['装备', 'Gear'],
  ['渡劫成功', 'Tribulation succeeded'], ['渡劫失败', 'Tribulation failed'], ['晋升', 'promoted to'],
  ['捕获成功', 'Captured'], ['抓捕失败', 'Capture failed'], ['炼丹成功', 'Alchemy success'], ['购买成功', 'Purchased'],
  ['兑换灵石', 'Sold for Spirit Stones'], ['生效', 'active'], ['分钟', ' min'],
  // 补全：技能 / 品级 / 悟道 / 活动 / 杂项
  ['裂空斩', 'Skyrend Slash'], ['旋风斩', 'Whirlwind'], ['万剑归宗', 'Myriad Swords'],
  ['单体爆发 2.2 倍', 'Single-target burst ×2.2'], ['范围 200 伤害 1.8 倍', 'AoE 200 · DMG ×1.8'], ['清屏大招 5 倍', 'Screen-clearing ult ×5'],
  ['需达到', ' needs '], ['解锁', ' to unlock'], ['修为', 'EXP'], ['已换上', 'Equipped '],
  ['周围没有可抓宠物', 'No capturable pets nearby'], ['副本', 'Dungeon'], ['累计', 'Total '],
  ['同类不叠加', 'does not stack'], ['(你)', '(you)'], ['（你）', '(you)'], ['灵宠·', 'Spirit Pet · '],
  ['凡品', 'Common'], ['灵品', 'Spirit'], ['宝品', 'Rare'], ['仙品', 'Immortal'], ['神品', 'Divine'],
  ['低级', 'Low '], ['中级', 'Mid '], ['高级', 'High '], ['顶级', 'Top '], ['仙级', 'Immortal '], ['终极', 'Ultimate '],
  ['剑心通明', 'Sword Heart'], ['天眼', 'Sky Eye'], ['破军', 'Warlord'], ['血饮', 'Bloodbath'], ['御风', 'Windrider'],
  ['通玄', 'Mystic'], ['悟性', 'Insight'], ['金刚', 'Vajra'], ['磐石', 'Bedrock'], ['横扫', 'Sweep'], ['分身', 'Split Image'], ['剑意', 'Sword Intent'],
  ['妖潮爆发', 'Beast Horde'], ['天降宝箱', 'Sky Chests'], ['灵泉降临', 'Spirit Spring'], ['天地异象', 'Aura Phenomenon'],
  ['斩妖除魔', 'Slay Demons'], ['开启灵匣', 'Open Chests'], ['每日渡劫', 'Daily Tribulation'], ['炼丹修行', 'Alchemy Practice'],
  ['月度伏妖', 'Monthly Slay'], ['月度飞升', 'Monthly Ascend'], ['灵兽结缘', 'Pet Bond'], ['淬炼法宝', 'Artifact Refining'],
  ['攻元丹', 'ATK Elixir'], ['御甲丹', 'DEF Elixir'], ['悟道丹', 'EXP Elixir'], ['疾风丹', 'Speed Elixir'], ['跃阶丹', 'Rank Elixir'],
  ['头冠', 'Crown'], ['肩甲', 'Pauldron'], ['法袍', 'Robe'], ['战靴', 'Boots'], ['兵器', 'Weapon'],
  ['法杖', 'Wand'], ['枪', 'Spear'], ['棍', 'Staff'], ['刀', 'Blade'], ['剑', 'Sword'], ['灵兽', 'Spirit Beast'], ['妖兽', 'Beast'],
  ['欢迎回来', 'Welcome back'], ['上次停在', 'last seen at'], ['卖全部', 'Sell all '], ['一键全升', 'Upgrade all'], ['已穿戴', 'Equipped'],
  ['日常修行', 'Daily Cultivation'], ['购买', 'Buy'], ['单价', ' unit price'], ['系', ' family'], ['需 ', 'Requires '],
  ['木妖王', 'Treant King'], ['沙王', 'Sand King'], ['尸王', 'Corpse King'], ['山君', 'Mountain Lord'], ['渊蛟王', 'Abyss Serpent King'], ['异变体', 'Mutant'], ['晶兽王', 'Crystal Beast King'], ['天将', 'Heavenly General'],
  ['降临，道友速往！', ' has arrived — head there now!'], ['妖潮', 'Beast Horde'], ['道友速往', 'head there now'],
  ['主域', 'Main'], ['劫境', 'Trial'], ['秘境', 'Secret'], ['无', 'None'],
  ['（成功率 ', ' (success '], ['）', ')'], ['（', ' ('], ['，', ', '], ['：', ': '], ['、', ' / '], ['。', '.'], ['！', '!'], ['？', '?'],
];
TERMS.sort((a, b) => b[0].length - a[0].length);

export function tr(s) {
  if (!isEN || typeof s !== 'string') return s;
  if (!/[\u4e00-\u9fff]/.test(s)) return s;
  if (Object.prototype.hasOwnProperty.call(DICT, s)) return DICT[s];
  let t = s;
  for (const [re, rep] of RULES) t = t.replace(re, rep);
  if (Object.prototype.hasOwnProperty.call(DICT, t)) return DICT[t];
  for (const [zh, en] of TERMS) if (t.includes(zh)) t = t.split(zh).join(en);
  t = t.replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').replace(/\s{2,}/g, ' ').trim();
  return t;
}

const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA']);
function translateSubtree(root) {
  if (!root) return;
  if (root.nodeType === 3) { const nv = root.nodeValue; const t = tr(nv); if (t !== nv) root.nodeValue = t; return; }
  if (root.nodeType !== 1 || SKIP.has(root.tagName)) return;
  if (root.hasAttribute) for (const a of ['placeholder', 'title', 'aria-label']) {
    const v = root.getAttribute(a); if (v) { const t = tr(v); if (t !== v) root.setAttribute(a, t); }
  }
  for (const c of root.childNodes) translateSubtree(c);
}

export function installI18n() {
  if (!isEN) return;
  document.documentElement.lang = 'en';
  globalThis.__tr = tr;
  const tt = document.title; const t2 = tr(tt); if (t2 !== tt) document.title = t2;
  translateSubtree(document.body);
  // 默认名字改成英文
  const nameIn = document.getElementById('inName');
  if (nameIn && nameIn.value === '道友') nameIn.value = 'Cultivator';
  const mo = new MutationObserver((muts) => {
    for (const m of muts) {
      if (m.type === 'childList') { for (const n of m.addedNodes) translateSubtree(n); }
      else if (m.type === 'characterData') { const nv = m.target.nodeValue; const t = tr(nv); if (t !== nv) m.target.nodeValue = t; }
      else if (m.type === 'attributes') { const v = m.target.getAttribute(m.attributeName); if (v) { const t = tr(v); if (t !== v) m.target.setAttribute(m.attributeName, t); } }
    }
  });
  mo.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['placeholder', 'title', 'aria-label'] });
}
