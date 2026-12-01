import type { UniformParamDef } from './uniformLayout';

export type Locale = 'fr' | 'en';
export type I18n = Readonly<Record<Locale, string>>;
export type ParamValue = number | string | boolean | readonly number[];
export interface ParamBase {
  readonly id: string;
  readonly label: I18n;
  readonly help: I18n;
  readonly unit: string;
  readonly tier: 'simple' | 'lab' | 'debug';
  readonly group: string;
  readonly owner: string;
  readonly uniform?: UniformParamDef['uniform'];
  readonly urlFlag?: string;
  readonly requires?: string;
}
interface Numeric {
  readonly min: number;
  readonly max: number;
  readonly step: number;
}
export type ParamDef = ParamBase &
  (
    | (Numeric & { readonly kind: 'number'; readonly default: number })
    | (Numeric & { readonly kind: 'vec'; readonly components: number; readonly default: readonly number[] })
    | {
        readonly kind: 'enum';
        readonly default: string;
        readonly options: readonly { readonly value: string; readonly label: I18n }[];
      }
    | { readonly kind: 'bool'; readonly default: boolean }
    | { readonly kind: 'color'; readonly default: string }
  );
export type ParamValues = Readonly<Record<string, ParamValue>>;
