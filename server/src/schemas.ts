import { z, type ZodError } from 'zod';
import { isValidDateStr, normalizeRemindDays } from './dates.js';

export const CATEGORIES = ['域名', 'VPS', '云服务', 'AI 订阅', '手机号', '代理订阅', '其他'] as const;
export const CURRENCIES = ['CNY', 'USD', 'EUR', 'JPY', 'HKD'] as const;
export const CYCLES = ['monthly', 'quarterly', 'semiannual', 'yearly'] as const;
export const ASSET_ICONS = [
  'globe',
  'server',
  'cloud',
  'sparkles',
  'smartphone',
  'shield',
  'database',
  'bot',
  'zap',
  'layers',
  'wifi',
  'terminal',
  'hard-drive',
  'activity',
  'package',
  'message-square',
  'bird',
] as const;
export const APP_ICONS = [...ASSET_ICONS, 'layout-grid'] as const;
export const APP_TONES = ['blue', 'violet', 'teal', 'orange', 'green', 'pink', 'gray'] as const;

export type AssetCategory = (typeof CATEGORIES)[number];
export type AssetIcon = (typeof ASSET_ICONS)[number];
export type AppIcon = (typeof APP_ICONS)[number];
export type AppTone = (typeof APP_TONES)[number];

export const CATEGORY_DEFAULT_ICON: Record<AssetCategory, AssetIcon> = {
  '域名': 'globe',
  'VPS': 'server',
  '云服务': 'cloud',
  'AI 订阅': 'sparkles',
  '手机号': 'smartphone',
  '代理订阅': 'shield',
  '其他': 'package',
};

const URL_PATTERN = /^https?:\/\/\S+$/i;

const httpUrl = z
  .string({ required_error: '请填写链接', invalid_type_error: '链接需为字符串' })
  .trim()
  .max(500, '链接不能超过 500 个字符')
  .refine((v) => URL_PATTERN.test(v), '链接需以 http:// 或 https:// 开头');

const optionalHttpUrl = z
  .string({ invalid_type_error: '链接需为字符串' })
  .trim()
  .max(500, '链接不能超过 500 个字符')
  .refine((v) => v === '' || URL_PATTERN.test(v), '链接需以 http:// 或 https:// 开头');

const dateString = z
  .string({ required_error: '请填写日期', invalid_type_error: '日期需为字符串' })
  .trim()
  .refine((v) => isValidDateStr(v), '日期需为合法的 YYYY-MM-DD 格式');

const objectParams = {
  required_error: '请求体不能为空',
  invalid_type_error: '请求体需为 JSON 对象',
} as const;

const remindDaysArraySchema = z.preprocess(
  (value) => (typeof value === 'number' ? [value] : value),
  z
    .array(
      z
        .number({ invalid_type_error: '提前提醒天数需为数字' })
        .int('提前提醒天数需为整数')
        .min(0, '提前提醒天数不能小于 0')
        .max(365, '提前提醒天数不能超过 365'),
      { invalid_type_error: '提前提醒天数需为数字数组', required_error: '请填写提前提醒天数' },
    )
    .max(366, '提前提醒天数数量过多')
    .transform((days) => normalizeRemindDays(days)),
);

const assetFields = {
  name: z
    .string({ required_error: '请填写服务名称', invalid_type_error: '服务名称需为字符串' })
    .trim()
    .min(1, '请填写服务名称')
    .max(120, '服务名称不能超过 120 个字符'),
  category: z.enum(CATEGORIES, { message: '分类不合法' }).default('域名'),
  icon: z.enum(ASSET_ICONS, { message: '图标不合法' }).optional(),
  provider: z
    .string({ invalid_type_error: '服务商需为字符串' })
    .trim()
    .max(120, '服务商不能超过 120 个字符')
    .default(''),
  amount: z
    .number({ invalid_type_error: '金额需为数字' })
    .finite('金额需为有效数字')
    .min(0, '金额不能小于 0')
    .max(1_000_000_000, '金额不能超过 1,000,000,000')
    .default(0),
  currency: z.enum(CURRENCIES, { message: '币种不合法' }).default('CNY'),
  cycle: z.enum(CYCLES, { message: '计费周期不合法' }).default('monthly'),
  nextDate: dateString,
  autoRenew: z.boolean({ invalid_type_error: '自动续费标记需为布尔值' }).default(false),
  url: optionalHttpUrl.default(''),
  remindDays: remindDaysArraySchema.default([7]),
  note: z
    .string({ invalid_type_error: '备注需为字符串' })
    .trim()
    .max(500, '备注不能超过 500 个字符')
    .default(''),
};

export const assetCreateSchema = z
  .object(assetFields, objectParams)
  .strict()
  .transform((value) => ({
    ...value,
    icon: value.icon ?? CATEGORY_DEFAULT_ICON[value.category],
  }));

export const assetUpdateSchema = z
  .object(
    {
      name: assetFields.name.optional(),
      category: assetFields.category.optional(),
      icon: assetFields.icon,
      provider: assetFields.provider.optional(),
      amount: assetFields.amount.optional(),
      currency: assetFields.currency.optional(),
      cycle: assetFields.cycle.optional(),
      nextDate: assetFields.nextDate.optional(),
      autoRenew: assetFields.autoRenew.optional(),
      url: assetFields.url.optional(),
      remindDays: assetFields.remindDays.optional(),
      note: assetFields.note.optional(),
    },
    objectParams,
  )
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: '请求体不能为空' });

export type AssetCreateInput = z.infer<typeof assetCreateSchema>;
export type AssetUpdateInput = z.infer<typeof assetUpdateSchema>;

const appFields = {
  name: z
    .string({ required_error: '请填写应用名称', invalid_type_error: '应用名称需为字符串' })
    .trim()
    .min(1, '请填写应用名称')
    .max(80, '应用名称不能超过 80 个字符'),
  url: httpUrl,
  desc: z
    .string({ invalid_type_error: '描述需为字符串' })
    .trim()
    .max(200, '描述不能超过 200 个字符')
    .default(''),
  group: z
    .string({ invalid_type_error: '分组需为字符串' })
    .trim()
    .max(40, '分组不能超过 40 个字符')
    .default('其他')
    .transform((v) => (v === '' ? '其他' : v)),
  order: z
    .number({ invalid_type_error: '排序需为数字' })
    .int('排序需为整数')
    .min(1, '排序不能小于 1')
    .max(100000, '排序过大')
    .optional(),
  icon: z.enum(APP_ICONS, { message: '图标不合法' }).default('layout-grid'),
  tone: z.enum(APP_TONES, { message: '色调不合法' }).default('blue'),
};

export const appCreateSchema = z.object(appFields, objectParams).strict();

export const appUpdateSchema = z
  .object(
    {
      name: appFields.name.optional(),
      url: appFields.url.optional(),
      desc: appFields.desc.optional(),
      group: appFields.group.optional(),
      order: appFields.order,
      icon: appFields.icon.optional(),
      tone: appFields.tone.optional(),
    },
    objectParams,
  )
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: '请求体不能为空' });

export type AppCreateInput = z.infer<typeof appCreateSchema>;
export type AppUpdateInput = z.infer<typeof appUpdateSchema>;

export const appMoveSchema = z
  .object(
    {
      dir: z.union([z.literal(-1), z.literal(1)], {
        errorMap: () => ({ message: '移动方向需为 -1 或 1' }),
      }),
    },
    objectParams,
  )
  .strict();

const switches = {
  defaultRemindDays: remindDaysArraySchema.optional(),
  notifyEnabled: z.boolean({ invalid_type_error: '到期提醒开关需为布尔值' }).optional(),
  serverMonitorEnabled: z.boolean({ invalid_type_error: '服务器监控开关需为布尔值' }).optional(),
  aiUsageEnabled: z.boolean({ invalid_type_error: 'AI 用量开关需为布尔值' }).optional(),
};

export const settingsUpdateSchema = z
  .object(switches, objectParams)
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: '请求体不能为空' });

export type SettingsUpdateInput = z.infer<typeof settingsUpdateSchema>;

export const readNotifsSchema = z
  .object(
    {
      ids: z
        .array(
          z
            .string({ invalid_type_error: '通知 ID 需为字符串' })
            .trim()
            .min(1, '通知 ID 不能为空')
            .max(200, '通知 ID 过长'),
          { required_error: '请填写通知 ID 列表', invalid_type_error: 'ids 需为字符串数组' },
        )
        .max(300, '通知数量过多'),
    },
    objectParams,
  )
  .strict();

export const ordersSchema = z
  .object(
    {
      ids: z
        .array(
          z
            .string({ invalid_type_error: '排序 ID 需为字符串' })
            .trim()
            .min(1, '排序 ID 不能为空')
            .max(200, '排序 ID 过长'),
          { required_error: '请填写排序 ID 列表', invalid_type_error: 'ids 需为字符串数组' },
        )
        .max(300, '列表过长'),
    },
    objectParams,
  )
  .strict();

/** 将 zod 错误整理为中文可读信息。 */
export function formatZodError(err: ZodError): string {
  const first = err.issues[0];
  if (!first) return '请求参数不合法';
  if (first.code === 'unrecognized_keys' && first.keys.length) {
    return `包含不支持的字段：${first.keys.join('、')}`;
  }
  const path = first.path.length ? `${first.path.join('.')}：` : '';
  return `${path}${first.message}`;
}
