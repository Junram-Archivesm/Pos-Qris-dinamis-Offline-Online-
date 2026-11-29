import { uid } from './format';

export type Operator = '+' | '-' | '×' | '÷';

export type CalcHistoryEntry = { id: string; text: string };

export type CalcState = {
  display: string;
  accumulator: number | null;
  operator: Operator | null;
  waiting: boolean;
  history: CalcHistoryEntry[];
};

export type CalcAction =
  | { type: 'digit'; value: string }
  | { type: 'dot' }
  | { type: 'operator'; value: Operator }
  | { type: 'equals' }
  | { type: 'clear' }
  | { type: 'backspace' }
  | { type: 'percent' }
  | { type: 'sign' }
  | { type: 'deleteHistory'; ids: string[] }
  | { type: 'clearHistory' };

export function initialCalc(): CalcState {
  return { display: '0', accumulator: null, operator: null, waiting: false, history: [] };
}

function round(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 1e10) / 1e10;
}

export function applyOperator(left: number, right: number, operator: Operator): number {
  switch (operator) {
    case '+':
      return round(left + right);
    case '-':
      return round(left - right);
    case '×':
      return round(left * right);
    case '÷':
      return right === 0 ? NaN : round(left / right);
    default:
      return right;
  }
}

export function formatCalcValue(value: number | string): string {
  if (typeof value === 'number' && Number.isNaN(value)) return 'Error';
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric)) return 'Error';
  return new Intl.NumberFormat('id-ID', { maximumFractionDigits: 8 }).format(numeric);
}

export function reduceCalc(state: CalcState, action: CalcAction): CalcState {
  switch (action.type) {
    case 'digit': {
      if (state.display === 'Error') return { ...initialCalc(), display: action.value };
      if (state.waiting) return { ...state, display: action.value, waiting: false };
      if (state.display.replace(/[-.]/g, '').length >= 12) return state;
      return { ...state, display: state.display === '0' ? action.value : `${state.display}${action.value}` };
    }

    case 'dot': {
      if (state.waiting) return { ...state, display: '0.', waiting: false };
      if (state.display.includes('.')) return state;
      return { ...state, display: `${state.display === 'Error' ? '0' : state.display}.` };
    }

    case 'operator': {
      const current = Number(state.display);
      if (state.operator && state.accumulator !== null && !state.waiting) {
        const result = applyOperator(state.accumulator, current, state.operator);
        const display = Number.isNaN(result) ? 'Error' : String(result);
        return { ...state, display, accumulator: Number.isNaN(result) ? null : result, operator: action.value, waiting: true };
      }
      return { ...state, accumulator: current, operator: action.value, waiting: true };
    }

    case 'equals': {
      if (state.operator === null || state.accumulator === null) return state;
      const right = Number(state.display);
      const result = applyOperator(state.accumulator, right, state.operator);
      if (Number.isNaN(result)) {
        return { ...initialCalc(), display: 'Error', history: state.history };
      }
      const expression = `${formatCalcValue(state.accumulator)} ${state.operator} ${formatCalcValue(right)} = ${formatCalcValue(result)}`;
      return {
        display: String(result),
        accumulator: null,
        operator: null,
        waiting: true,
        history: [{ id: uid('calc'), text: expression }, ...state.history].slice(0, 6),
      };
    }

    case 'clear':
      return { ...initialCalc(), history: state.history };

    case 'backspace': {
      if (state.waiting) return state;
      if (state.display === 'Error') return { ...state, display: '0' };
      const next = state.display.slice(0, -1);
      return { ...state, display: next === '' || next === '-' ? '0' : next };
    }

    case 'percent': {
      const value = Number(state.display);
      if (!Number.isFinite(value)) return state;
      return { ...state, display: String(round(value / 100)), waiting: false };
    }

    case 'deleteHistory':
      return { ...state, history: state.history.filter((item) => !action.ids.includes(item.id)) };

    case 'clearHistory':
      return { ...state, history: [] };

    case 'sign': {
      if (state.display === '0' || state.display === 'Error') return state;
      return { ...state, display: state.display.startsWith('-') ? state.display.slice(1) : `-${state.display}` };
    }

    default:
      return state;
  }
}
