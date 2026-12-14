import type { CrateDataType, EvaluationResult, LessonSpec, TraceStep } from '../core/types';

type PyVal = number | string | boolean | PyVal[];

interface ParsedLine {
  idx: number;
  raw: string;
  text: string;
  indent: number;
}

const PYTHON_KEYWORDS = new Set([
  'False', 'None', 'True', 'and', 'as', 'assert', 'break', 'class', 'continue',
  'def', 'del', 'elif', 'else', 'except', 'finally', 'for', 'from', 'global',
  'if', 'import', 'in', 'is', 'lambda', 'nonlocal', 'not', 'or', 'pass',
  'raise', 'return', 'try', 'while', 'with', 'yield',
]);

function formatPyVal(v: PyVal): string {
  if (Array.isArray(v)) {
    return `[${v.map((x) => (typeof x === 'string' ? `'${x}'` : formatPyVal(x))).join(', ')}]`;
  }
  if (typeof v === 'boolean') return v ? 'True' : 'False';
  return String(v);
}

function inferCrateType(v: PyVal): CrateDataType {
  if (Array.isArray(v)) return 'list';
  if (typeof v === 'boolean') return 'bool';
  if (typeof v === 'string') return 'str';
  return Number.isInteger(v) ? 'int' : 'float';
}

function isValidIdent(name: string): boolean {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !PYTHON_KEYWORDS.has(name);
}

function splitTopLevelArgs(input: string): string[] {
  const result: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let cur = '';
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      cur += ch;
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
    } else if (ch === '(' || ch === '[') {
      depth++;
      cur += ch;
    } else if (ch === ')' || ch === ']') {
      depth--;
      cur += ch;
    } else if (ch === ',' && depth === 0) {
      result.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) result.push(cur.trim());
  return result;
}

function splitBinaryOp(expr: string, ops: string[]): { left: string; op: string; right: string } | null {
  let depth = 0;
  let quote: string | null = null;
  for (let i = expr.length - 1; i >= 1; i--) {
    const ch = expr[i];
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === ')' || ch === ']') depth++;
    else if (ch === '(' || ch === '[') depth--;
    else if (depth === 0) {
      for (const op of ops) {
        if (op.length === 2 && i >= 1 && expr.slice(i - 1, i + 1) === op) {
          const left = expr.slice(0, i - 1).trim();
          const right = expr.slice(i + 1).trim();
          if (left && right) return { left, op, right };
        } else if (op.length === 1 && ch === op && expr[i - 1] !== '/' && expr[i + 1] !== '/') {
          const left = expr.slice(0, i).trim();
          const right = expr.slice(i + 1).trim();
          if (left && right) return { left, op, right };
        }
      }
    }
  }
  return null;
}

function evalSafeExpr(
  exprRaw: string,
  env: Record<string, PyVal>,
  mockInputStr: string,
  funcs: Record<string, { params: string[]; body: ParsedLine[] }>
): { value?: PyVal; error?: string; errorCode?: string } {
  const expr = exprRaw.trim();
  if (!expr) return { error: 'Biểu thức đang trống.', errorCode: 'SyntaxError' };

  if (/[+\-*/%]\s*[*/%]/.test(expr) || /\+\s*\*/.test(expr)) {
    return { error: `Lỗi cú pháp toán tử liền nhau trong "${expr}".`, errorCode: 'SyntaxError' };
  }

  if (
    (expr.startsWith('"') && expr.endsWith('"') && expr.indexOf('"', 1) === expr.length - 1) ||
    (expr.startsWith("'") && expr.endsWith("'") && expr.indexOf("'", 1) === expr.length - 1)
  ) {
    return { value: expr.slice(1, -1) };
  }

  if (expr === 'True') return { value: true };
  if (expr === 'False') return { value: false };
  if (/^-?\d+(\.\d+)?$/.test(expr)) return { value: Number(expr) };

  if (expr.startsWith('[') && expr.endsWith(']')) {
    const inner = expr.slice(1, -1).trim();
    if (!inner) return { value: [] };
    const items = splitTopLevelArgs(inner);
    const out: PyVal[] = [];
    for (const it of items) {
      const r = evalSafeExpr(it, env, mockInputStr, funcs);
      if (r.error) return r;
      out.push(r.value as PyVal);
    }
    return { value: out };
  }

  if (/^input\s*\(.*\)$/.test(expr)) return { value: mockInputStr };
  const castMatch = expr.match(/^(int|float|str|len)\s*\((.*)\)$/);
  if (castMatch) {
    const fnName = castMatch[1];
    const inner = evalSafeExpr(castMatch[2], env, mockInputStr, funcs);
    if (inner.error) return inner;
    const v = inner.value as PyVal;
    if (fnName === 'int') {
      if (typeof v === 'string' && !/^-?\d+$/.test(v.trim())) {
        return { error: `ValueError: Không thể ép int("${v}") trực tiếp vì có phần thập phân/chữ.`, errorCode: 'ValueError' };
      }
      return { value: Math.trunc(Number(v)) };
    }
    if (fnName === 'float') return { value: Number(v) };
    if (fnName === 'str') return { value: formatPyVal(v) };
    if (fnName === 'len') {
      if (typeof v === 'string' || Array.isArray(v)) return { value: v.length };
      return { error: 'TypeError: len() chỉ dùng cho xâu hoặc danh sách.', errorCode: 'TypeError' };
    }
  }

  const methodMatch = expr.match(/^(.+)\.(split|join|find)\s*\((.*)\)$/);
  if (methodMatch) {
    const targetRes = evalSafeExpr(methodMatch[1], env, mockInputStr, funcs);
    if (targetRes.error) return targetRes;
    const mName = methodMatch[2];
    const argRaw = methodMatch[3].trim();
    const target = targetRes.value as PyVal;

    if (mName === 'split') {
      if (typeof target !== 'string') return { error: 'AttributeError: split() chỉ dùng trên xâu.', errorCode: 'AttributeError' };
      if (!argRaw) return { value: target.trim().split(/\s+/).filter(Boolean) };
      const sepRes = evalSafeExpr(argRaw, env, mockInputStr, funcs);
      if (sepRes.error) return sepRes;
      return { value: target.split(String(sepRes.value)) };
    }
    if (mName === 'join') {
      if (typeof target !== 'string') {
        return { error: 'AttributeError: Cú pháp đúng là "<kí tự nối>".join(danh_sách), không phải ds.join(...).', errorCode: 'AttributeError' };
      }
      const listRes = evalSafeExpr(argRaw, env, mockInputStr, funcs);
      if (listRes.error) return listRes;
      if (!Array.isArray(listRes.value)) return { error: 'TypeError: Đối số của join() phải là danh sách.', errorCode: 'TypeError' };
      return { value: listRes.value.map((x) => String(x)).join(target) };
    }
    if (mName === 'find') {
      if (typeof target !== 'string') return { error: 'AttributeError: find() chỉ dùng trên xâu.', errorCode: 'AttributeError' };
      const subRes = evalSafeExpr(argRaw, env, mockInputStr, funcs);
      if (subRes.error) return subRes;
      return { value: target.indexOf(String(subRes.value)) };
    }
  }

  const inMatch = expr.match(/^(.+?)\s+in\s+(.+)$/);
  if (inMatch) {
    const left = evalSafeExpr(inMatch[1], env, mockInputStr, funcs);
    const right = evalSafeExpr(inMatch[2], env, mockInputStr, funcs);
    if (left.error) return left;
    if (right.error) return right;
    if (typeof right.value === 'string') {
      if (typeof left.value !== 'string') {
        return { error: 'TypeError: Phép kiểm tra "in" trên xâu yêu cầu vế trái là xâu kí tự.', errorCode: 'TypeError' };
      }
      return { value: right.value.includes(left.value) };
    }
    if (Array.isArray(right.value)) {
      return { value: right.value.includes(left.value as PyVal) };
    }
    return { error: 'TypeError: Vế phải của toán tử in phải là xâu hoặc danh sách.', errorCode: 'TypeError' };
  }

  const idxMatch = expr.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*\[(.+)\]$/);
  if (idxMatch) {
    const container = env[idxMatch[1]];
    if (container === undefined) return { error: `NameError: Biến "${idxMatch[1]}" chưa được khai báo.`, errorCode: 'NameError' };
    const idxRes = evalSafeExpr(idxMatch[2], env, mockInputStr, funcs);
    if (idxRes.error) return idxRes;
    const idx = Number(idxRes.value);
    if (Array.isArray(container) || typeof container === 'string') {
      const resolved = idx < 0 ? container.length + idx : idx;
      if (resolved < 0 || resolved >= container.length) {
        return {
          error: `IndexError: Chỉ số [${idx}] vượt ngoài phạm vi 0..${container.length - 1}! Cánh tay robot đụng tường.`,
          errorCode: 'IndexError',
        };
      }
      return { value: container[resolved] };
    }
  }

  const callMatch = expr.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*\((.*)\)$/);
  if (callMatch && funcs[callMatch[1]]) {
    const fnDef = funcs[callMatch[1]];
    const argStrs = callMatch[2].trim() ? splitTopLevelArgs(callMatch[2]) : [];
    if (argStrs.length !== fnDef.params.length) {
      return {
        error: `TypeError: Hàm ${callMatch[1]}() cần ${fnDef.params.length} đối số nhưng nhận ${argStrs.length} (nổ cầu chì chân chip!).`,
        errorCode: 'TypeError',
      };
    }
    const localEnv: Record<string, PyVal> = { ...env };
    for (let i = 0; i < fnDef.params.length; i++) {
      const av = evalSafeExpr(argStrs[i], env, mockInputStr, funcs);
      if (av.error) return av;
      localEnv[fnDef.params[i]] = av.value as PyVal;
    }
    for (const bl of fnDef.body) {
      if (bl.text.startsWith('return ')) {
        return evalSafeExpr(bl.text.slice(7), localEnv, mockInputStr, funcs);
      }
    }
    return { value: 'None' };
  }

  const cmpMatch = expr.match(/^(.+?)\s*(<=|>=|==|!=|<|>)\s*(.+)$/);
  if (cmpMatch) {
    const l = evalSafeExpr(cmpMatch[1], env, mockInputStr, funcs);
    const r = evalSafeExpr(cmpMatch[3], env, mockInputStr, funcs);
    if (l.error) return l;
    if (r.error) return r;
    const op = cmpMatch[2];
    const lv = l.value as number;
    const rv = r.value as number;
    if (op === '<=') return { value: lv <= rv };
    if (op === '>=') return { value: lv >= rv };
    if (op === '==') return { value: lv === rv };
    if (op === '!=') return { value: lv !== rv };
    if (op === '<') return { value: lv < rv };
    return { value: lv > rv };
  }

  const addSplit = splitBinaryOp(expr, ['+', '-']);
  if (addSplit) {
    const l = evalSafeExpr(addSplit.left, env, mockInputStr, funcs);
    const r = evalSafeExpr(addSplit.right, env, mockInputStr, funcs);
    if (l.error) return l;
    if (r.error) return r;
    if (addSplit.op === '+') {
      if (typeof l.value === 'string' && typeof r.value === 'string') return { value: l.value + r.value };
      if (typeof l.value === 'number' && typeof r.value === 'number') return { value: l.value + r.value };
      return {
        error: 'TypeError: Không thể cộng trực tiếp xâu kí tự (str) với số! Hãy ép kiểu int() trước.',
        errorCode: 'TypeError',
      };
    }
    return { value: Number(l.value) - Number(r.value) };
  }

  const mulSplit = splitBinaryOp(expr, ['//', '/', '*', '%']);
  if (mulSplit) {
    const l = evalSafeExpr(mulSplit.left, env, mockInputStr, funcs);
    const r = evalSafeExpr(mulSplit.right, env, mockInputStr, funcs);
    if (l.error) return l;
    if (r.error) return r;
    const lv = Number(l.value);
    const rv = Number(r.value);
    if ((mulSplit.op === '/' || mulSplit.op === '//' || mulSplit.op === '%') && rv === 0) {
      return { error: 'ZeroDivisionError: Không thể chia cho 0!', errorCode: 'ZeroDivisionError' };
    }
    if (mulSplit.op === '*') return { value: lv * rv };
    if (mulSplit.op === '/') return { value: lv / rv };
    if (mulSplit.op === '//') return { value: Math.floor(lv / rv) };
    return { value: lv % rv };
  }

  if (isValidIdent(expr)) {
    if (expr in env) return { value: env[expr] };
    return { error: `NameError: Biến "${expr}" chưa được khởi tạo hoặc nằm ngoài phạm vi.`, errorCode: 'NameError' };
  }

  return { error: `SyntaxError: Không thể phân tích biểu thức "${expr}".`, errorCode: 'SyntaxError' };
}

function snapshotVars(env: Record<string, PyVal>): string {
  const entries = Object.entries(env);
  if (entries.length === 0) return '—';
  return entries.map(([k, v]) => `${k}=${formatPyVal(v)}`).join(', ');
}

function collectIndentedBlock(lines: ParsedLine[], startIdx: number, parentIndent: number): { body: ParsedLine[]; nextIdx: number } {
  const body: ParsedLine[] = [];
  let j = startIdx;
  while (j < lines.length && lines[j].indent > parentIndent) {
    body.push(lines[j]);
    j++;
  }
  return { body, nextIdx: j };
}

/** Main 3-Tier Fair Grading Evaluator across ALL 13 lessons (Bài 16..28) */
export function evaluateLessonProgram(lesson: LessonSpec, rawLines: string[]): EvaluationResult {
  const lines: ParsedLine[] = rawLines
    .map((raw, idx) => ({
      idx,
      raw,
      text: raw.trim(),
      indent: (raw.match(/^ */) || [''])[0].length,
    }))
    .filter((l) => l.text.length > 0 && !l.text.startsWith('#'));

  if (lines.length === 0) {
    return {
      tier: 3,
      passed: false,
      isInfiniteLoop: false,
      errorCode: 'EmptyCode',
      feedbackTitle: 'Bảng mạch đang trống',
      feedbackMessage: 'Hãy lắp các khối lệnh hoặc viết đoạn mã Python trước khi bấm Chạy.',
      actualSummary: 'Chưa có lệnh',
      expectedSummary: lesson.goalLabel,
      steps: [],
    };
  }

  const env: Record<string, PyVal> = {};
  const funcs: Record<string, { params: string[]; body: ParsedLine[] }> = {};
  const outputs: string[] = [];
  const steps: TraceStep[] = [];
  const mockInputStr = '12';
  let stepNo = 0;

  const failTier3 = (
    errorCode: string,
    msg: string,
    lineIdx?: number,
    isInf = false
  ): EvaluationResult => ({
    tier: 3,
    passed: false,
    isInfiniteLoop: isInf,
    errorLineIdx: lineIdx,
    errorCode,
    feedbackTitle: isInf ? 'CẢNH BÁO: Vòng lặp vô hạn!' : `Sự cố ${errorCode}`,
    feedbackMessage: msg,
    actualSummary: outputs.join(' | ') || snapshotVars(env),
    expectedSummary: lesson.goalLabel,
    steps,
  });

  let i = 0;
  while (i < lines.length) {
    const l = lines[i];

    if (/^print\s+[^(\s]/.test(l.text)) {
      return failTier3('SyntaxError', `Dòng ${l.idx + 1}: Lệnh print() trong Python 3 cần cặp dấu ngoặc tròn ().`, l.idx);
    }

    const immutMatch = l.text.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*\[.+\]\s*=/);
    if (immutMatch && typeof env[immutMatch[1]] === 'string') {
      return failTier3(
        'TypeError',
        `Dòng ${l.idx + 1}: Xâu kí tự "${immutMatch[1]}" là bất biến (immutable), không thể gán sửa trực tiếp từng toa chữ!`,
        l.idx
      );
    }

    // Function definition: def name(a, b):
    if (l.text.startsWith('def ') || l.text.startsWith('func ')) {
      if (l.text.startsWith('func ')) {
        return failTier3('SyntaxError', `Dòng ${l.idx + 1}: Python dùng từ khóa "def", không dùng "func".`, l.idx);
      }
      if (!l.text.endsWith(':')) {
        return failTier3('SyntaxError', `Dòng ${l.idx + 1}: Thiếu dấu hai chấm ":" ở cuối dòng định nghĩa hàm def.`, l.idx);
      }
      const defMatch = l.text.match(/^def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)\s*:$/);
      if (!defMatch) {
        return failTier3('SyntaxError', `Dòng ${l.idx + 1}: Cú pháp định nghĩa hàm chưa đúng.`, l.idx);
      }
      const fnName = defMatch[1];
      const params = defMatch[2].trim() ? defMatch[2].split(',').map((s) => s.trim()) : [];
      const { body, nextIdx } = collectIndentedBlock(lines, i + 1, l.indent);
      if (body.length === 0) {
        return failTier3('IndentationError', `Thân hàm ${fnName}() cần thụt lề 4 dấu cách.`, l.idx);
      }
      funcs[fnName] = { params, body };
      stepNo++;
      steps.push({
        step: stepNo,
        lineIdx: l.idx,
        varsSnapshot: `chip ${fnName}(${params.join(', ')})`,
        conditionText: 'Đúc chip def',
        outputText: outputs.join(' | ') || '—',
        action: `Đóng gói hàm ${fnName}(${params.join(', ')})`,
        crateValue: `def ${fnName}`,
        crateType: 'def',
        progressRatio: 0.45,
      });
      i = nextIdx;
      continue;
    }

    // Direct void function call: nap()
    const voidCall = l.text.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*\((.*)\)$/);
    if (voidCall && funcs[voidCall[1]]) {
      const fnDef = funcs[voidCall[1]];
      let hasGlobal = false;
      const globalVars = new Set<string>();
      for (const bl of fnDef.body) {
        if (bl.text.startsWith('local ')) {
          return failTier3('SyntaxError', `Dòng ${bl.idx + 1}: Python không có từ khóa "local", hãy dùng "global".`, bl.idx);
        }
        if (bl.text.startsWith('global ')) {
          hasGlobal = true;
          bl.text.slice(7).split(',').forEach((g) => globalVars.add(g.trim()));
          continue;
        }
        const assignM = bl.text.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$/);
        if (assignM) {
          const targetVar = assignM[1];
          const rhs = assignM[2];
          if (targetVar in env && rhs.includes(targetVar) && !globalVars.has(targetVar)) {
            return failTier3(
              'UnboundLocalError',
              `Dòng ${bl.idx + 1}: Tường kính chặn sửa biến toàn cục "${targetVar}"! Cần mở van "global ${targetVar}" trước.`,
              bl.idx
            );
          }
          const res = evalSafeExpr(rhs, env, mockInputStr, funcs);
          if (res.error) return failTier3(res.errorCode || 'Error', res.error, bl.idx);
          if (hasGlobal && globalVars.has(targetVar)) {
            env[targetVar] = res.value as PyVal;
            stepNo++;
            steps.push({
              step: stepNo,
              lineIdx: bl.idx,
              varsSnapshot: snapshotVars(env),
              conditionText: `global ${targetVar}`,
              outputText: outputs.join(' | ') || '—',
              action: `Cập nhật biến toàn cục ${targetVar} = ${formatPyVal(env[targetVar])}`,
              crateValue: formatPyVal(env[targetVar]),
              crateType: inferCrateType(env[targetVar]),
              progressRatio: 0.85,
            });
          }
        }
      }
      i++;
      continue;
    }

    // if / elif / else statement (QA-04 upgrade)
    if (l.text.startsWith('if ')) {
      if (!l.text.endsWith(':')) {
        return failTier3('SyntaxError', `Dòng ${l.idx + 1}: Thiếu dấu hai chấm ":" cuối câu lệnh if.`, l.idx);
      }
      const condRaw = l.text.slice(3, -1).trim();
      if (/[^=!<>]=[^=]/.test(condRaw)) {
        return failTier3('SyntaxError', `Dòng ${l.idx + 1}: So sánh bằng phải dùng "==", không dùng dấu gán "=".`, l.idx);
      }
      const ifBlock = collectIndentedBlock(lines, i + 1, l.indent);
      if (ifBlock.body.length === 0) {
        return failTier3('IndentationError', `Dòng ${l.idx + 2}: Thân lệnh if phải thụt lề 4 dấu cách! Bảng mạch bị hở chân.`, l.idx);
      }

      const branches: Array<{ condExpr: string | null; headerIdx: number; body: ParsedLine[] }> = [
        { condExpr: condRaw, headerIdx: l.idx, body: ifBlock.body },
      ];
      let cursor = ifBlock.nextIdx;

      while (cursor < lines.length && lines[cursor].indent === l.indent) {
        const nextL = lines[cursor];
        if (nextL.text.startsWith('elif ')) {
          if (!nextL.text.endsWith(':')) {
            return failTier3('SyntaxError', `Dòng ${nextL.idx + 1}: Thiếu dấu ":" cuối elif.`, nextL.idx);
          }
          const elifBlock = collectIndentedBlock(lines, cursor + 1, nextL.indent);
          if (elifBlock.body.length === 0) {
            return failTier3('IndentationError', `Thân lệnh elif cần thụt lề 4 dấu cách.`, nextL.idx);
          }
          branches.push({ condExpr: nextL.text.slice(5, -1).trim(), headerIdx: nextL.idx, body: elifBlock.body });
          cursor = elifBlock.nextIdx;
        } else if (/^else\s*:$/.test(nextL.text)) {
          const elseBlock = collectIndentedBlock(lines, cursor + 1, nextL.indent);
          if (elseBlock.body.length === 0) {
            return failTier3('IndentationError', `Thân lệnh else cần thụt lề 4 dấu cách.`, nextL.idx);
          }
          branches.push({ condExpr: null, headerIdx: nextL.idx, body: elseBlock.body });
          cursor = elseBlock.nextIdx;
          break;
        } else {
          break;
        }
      }

      let taken = false;
      for (const br of branches) {
        if (br.condExpr === null) {
          stepNo++;
          steps.push({
            step: stepNo,
            lineIdx: br.headerIdx,
            varsSnapshot: snapshotVars(env),
            conditionText: 'else → True',
            outputText: outputs.join(' | ') || '—',
            action: 'Cổng gạt rẽ nhánh else',
            crateValue: 'else',
            crateType: 'bool',
            progressRatio: 0.65,
          });
          for (const bl of br.body) {
            const stErr = execSimpleLine(bl, env, outputs, steps, mockInputStr, funcs, () => ++stepNo, 0.9);
            if (stErr) return failTier3(stErr.code, stErr.msg, bl.idx);
          }
          taken = true;
          break;
        }
        const condRes = evalSafeExpr(br.condExpr, env, mockInputStr, funcs);
        if (condRes.error) return failTier3(condRes.errorCode || 'Error', condRes.error, br.headerIdx);
        const isTrue = Boolean(condRes.value);
        stepNo++;
        steps.push({
          step: stepNo,
          lineIdx: br.headerIdx,
          varsSnapshot: snapshotVars(env),
          conditionText: `${br.condExpr} → ${isTrue ? 'True' : 'False'}`,
          outputText: outputs.join(' | ') || '—',
          action: isTrue ? 'Cổng gạt mở làn XANH (True)' : 'Cổng gạt rẽ làn ĐỎ (False)',
          crateValue: isTrue ? 'True' : 'False',
          crateType: 'bool',
          progressRatio: 0.55,
        });
        if (isTrue) {
          for (const bl of br.body) {
            const stErr = execSimpleLine(bl, env, outputs, steps, mockInputStr, funcs, () => ++stepNo, 0.9);
            if (stErr) return failTier3(stErr.code, stErr.msg, bl.idx);
          }
          taken = true;
          break;
        }
      }
      void taken;
      i = cursor;
      continue;
    }

    // for loop: supports both `for k in range(...):` (including nested parens like len(A)) and `for item in iterable:` (QA-04 upgrade)
    if (l.text.startsWith('for ')) {
      if (!l.text.endsWith(':')) {
        return failTier3('SyntaxError', `Dòng ${l.idx + 1}: Thiếu dấu ":" cuối dòng for.`, l.idx);
      }
      const forHeader = l.text.slice(4, -1).trim();
      const inPos = forHeader.indexOf(' in ');
      if (inPos === -1) {
        return failTier3('SyntaxError', `Dòng ${l.idx + 1}: Thiếu từ khóa "in" trong vòng lặp for.`, l.idx);
      }
      const loopVar = forHeader.slice(0, inPos).trim();
      const iterableExpr = forHeader.slice(inPos + 4).trim();
      if (!isValidIdent(loopVar)) {
        return failTier3('SyntaxError', `Dòng ${l.idx + 1}: Biến lặp "${loopVar}" không hợp lệ.`, l.idx);
      }

      const { body, nextIdx } = collectIndentedBlock(lines, i + 1, l.indent);
      if (body.length === 0) {
        return failTier3('IndentationError', `Thân vòng lặp for cần thụt lề 4 dấu cách.`, l.idx);
      }

      const rangeM = iterableExpr.match(/^range\s*\((.*)\)$/);
      let iterValues: PyVal[] = [];
      if (rangeM) {
        const argParts = splitTopLevelArgs(rangeM[1]);
        if (argParts.length === 0 || argParts.length > 3) {
          return failTier3('TypeError', `Hàm range() nhận từ 1 đến 3 đối số.`, l.idx);
        }
        const evalArgs: number[] = [];
        for (const ap of argParts) {
          const r = evalSafeExpr(ap, env, mockInputStr, funcs);
          if (r.error) return failTier3(r.errorCode || 'Error', r.error, l.idx);
          evalArgs.push(Number(r.value));
        }
        const start = evalArgs.length === 1 ? 0 : evalArgs[0];
        const stop = evalArgs.length === 1 ? evalArgs[0] : evalArgs[1];
        const step = evalArgs.length >= 3 ? evalArgs[2] : 1;
        if (step === 0) return failTier3('ValueError', `Bước nhảy range() không được bằng 0.`, l.idx);
        for (let val = start; step > 0 ? val < stop : val > stop; val += step) {
          iterValues.push(val);
          if (iterValues.length >= 20) break;
        }
      } else {
        const seqRes = evalSafeExpr(iterableExpr, env, mockInputStr, funcs);
        if (seqRes.error) return failTier3(seqRes.errorCode || 'Error', seqRes.error, l.idx);
        if (Array.isArray(seqRes.value)) {
          iterValues = seqRes.value.slice(0, 20);
        } else if (typeof seqRes.value === 'string') {
          iterValues = Array.from(seqRes.value).slice(0, 20);
        } else {
          return failTier3('TypeError', `Đối tượng "${iterableExpr}" không thể duyệt lặp.`, l.idx);
        }
      }

      const totalIters = Math.max(1, iterValues.length);
      for (let idxVal = 0; idxVal < iterValues.length; idxVal++) {
        env[loopVar] = iterValues[idxVal];
        for (const bl of body) {
          const stErr = execSimpleLine(
            bl,
            env,
            outputs,
            steps,
            mockInputStr,
            funcs,
            () => ++stepNo,
            Math.min(1, (idxVal + 1) / Math.max(5, totalIters))
          );
          if (stErr) return failTier3(stErr.code, stErr.msg, bl.idx);
        }
      }
      i = nextIdx;
      continue;
    }

    // while cond: (Bài 21 — with Infinite Loop Detection!)
    if (l.text.startsWith('while ')) {
      if (!l.text.endsWith(':')) {
        return failTier3('SyntaxError', `Dòng ${l.idx + 1}: Thiếu dấu ":" cuối câu lệnh while.`, l.idx);
      }
      const condRaw = l.text.slice(6, -1).trim();
      const { body, nextIdx } = collectIndentedBlock(lines, i + 1, l.indent);
      if (body.length === 0) {
        return failTier3('IndentationError', `Thân vòng lặp while đang trống hoặc chưa thụt lề 4 dấu cách.`, l.idx);
      }
      let iter = 0;
      while (true) {
        const condRes = evalSafeExpr(condRaw, env, mockInputStr, funcs);
        if (condRes.error) return failTier3(condRes.errorCode || 'Error', condRes.error, l.idx);
        if (!condRes.value) {
          stepNo++;
          steps.push({
            step: stepNo,
            lineIdx: l.idx,
            varsSnapshot: snapshotVars(env),
            conditionText: `${condRaw} → False`,
            outputText: outputs.join(' | ') || '—',
            action: 'Điều kiện sai — dừng vòng lặp an toàn',
            crateValue: 'STOP',
            crateType: 'bool',
            progressRatio: Math.min(1, Number(env.S ?? 0) / (lesson.targetValue || 15)),
            isDone: true,
          });
          break;
        }
        iter++;
        if (iter > 8) {
          stepNo++;
          steps.push({
            step: stepNo,
            lineIdx: l.idx,
            varsSnapshot: snapshotVars(env),
            conditionText: `${condRaw} → True (VÔ TẬN)`,
            outputText: 'QUÁ TẢI DÂY CHUYỀN',
            action: 'Cảnh báo lặp vô hạn! Bấm NGẮT KHẨN CẤP (Ctrl+C)',
            crateValue: '∞',
            crateType: 'int',
            progressRatio: 1,
            isInfinite: true,
          });
          return failTier3(
            'InfiniteLoop',
            'Điều kiện while luôn đúng (thiếu lệnh cập nhật biến đếm k = k + 1 hoặc giảm sai chiều). Hãy bấm NGẮT KHẨN CẤP (Ctrl+C)!',
            l.idx,
            true
          );
        }
        for (const bl of body) {
          const stErr = execSimpleLine(
            bl,
            env,
            outputs,
            steps,
            mockInputStr,
            funcs,
            () => ++stepNo,
            Math.min(1, Number(env.S ?? iter) / (lesson.targetValue || 15))
          );
          if (stErr) return failTier3(stErr.code, stErr.msg, bl.idx);
        }
      }
      i = nextIdx;
      continue;
    }

    const stErr = execSimpleLine(l, env, outputs, steps, mockInputStr, funcs, () => ++stepNo, Math.min(1, (i + 1) / lines.length));
    if (stErr) return failTier3(stErr.code, stErr.msg, l.idx);
    i++;
  }

  // ---------- 3-Tier Fair Grading Verdict ----------
  const joinedOutput = outputs.join('\n').trim();
  const expectedOut = lesson.targetOutput.replace(/\\n/g, '\n').trim();
  const hasTargetVal = typeof lesson.targetValue === 'number';
  const envMatchesTarget =
    hasTargetVal &&
    (Number(env.S) === lesson.targetValue ||
      Number(env.tong) === lesson.targetValue ||
      Number(env.kq) === lesson.targetValue);

  const outputMatches =
    joinedOutput === expectedOut ||
    (expectedOut.length > 0 && joinedOutput.toLowerCase() === expectedOut.toLowerCase()) ||
    (lesson.id === 21 && (Number(env.S) === 15 || joinedOutput === '15'));

  if (outputMatches || (lesson.id === 21 && envMatchesTarget)) {
    return {
      tier: 1,
      passed: true,
      isInfiniteLoop: false,
      feedbackTitle: 'Chuẩn mục tiêu!',
      feedbackMessage: `Hệ thống vận hành chính xác (${lesson.goalLabel}).`,
      actualSummary: joinedOutput || snapshotVars(env),
      expectedSummary: lesson.goalLabel,
      steps,
    };
  }

  return {
    tier: 2,
    passed: false,
    isInfiniteLoop: false,
    feedbackTitle: 'Chạy được nhưng chưa khớp mục tiêu',
    feedbackMessage: `Chương trình không lỗi cú pháp nhưng kết quả hiện tại là "${joinedOutput || snapshotVars(env)}" (mục tiêu: ${lesson.goalLabel}). Hãy mở Bảng vết để soi từng bước!`,
    actualSummary: joinedOutput || snapshotVars(env),
    expectedSummary: lesson.goalLabel,
    steps,
  };
}

function execSimpleLine(
  line: ParsedLine,
  env: Record<string, PyVal>,
  outputs: string[],
  steps: TraceStep[],
  mockInputStr: string,
  funcs: Record<string, { params: string[]; body: ParsedLine[] }>,
  nextStep: () => number,
  progressRatio: number
): { code: string; msg: string } | null {
  const txt = line.text;

  const printM = txt.match(/^print\s*\((.*)\)$/);
  if (printM) {
    const args = splitTopLevelArgs(printM[1]);
    const vals: string[] = [];
    let lastType: CrateDataType = 'str';
    for (const a of args) {
      const r = evalSafeExpr(a, env, mockInputStr, funcs);
      if (r.error) return { code: r.errorCode || 'Error', msg: r.error };
      vals.push(formatPyVal(r.value as PyVal));
      lastType = inferCrateType(r.value as PyVal);
    }
    const lineOut = vals.join(' ');
    outputs.push(lineOut);
    steps.push({
      step: nextStep(),
      lineIdx: line.idx,
      varsSnapshot: snapshotVars(env),
      conditionText: 'print()',
      outputText: lineOut,
      action: `Xuất thành phẩm: ${lineOut}`,
      crateValue: lineOut,
      crateType: lastType,
      progressRatio,
    });
    return null;
  }

  const listMut = txt.match(/^([A-Za-z_][A-Za-z0-9_]*)\.(append|remove|clear)\s*\((.*)\)$/);
  if (listMut) {
    const arr = env[listMut[1]];
    if (!Array.isArray(arr)) return { code: 'NameError', msg: `Danh sách "${listMut[1]}" chưa tồn tại.` };
    const method = listMut[2];
    if (method === 'clear') {
      arr.length = 0;
    } else {
      const argRes = evalSafeExpr(listMut[3], env, mockInputStr, funcs);
      if (argRes.error) return { code: argRes.errorCode || 'Error', msg: argRes.error };
      if (method === 'append') {
        arr.push(argRes.value as PyVal);
      } else if (method === 'remove') {
        const idx = arr.indexOf(argRes.value as PyVal);
        if (idx === -1) {
          return {
            code: 'ValueError',
            msg: `ValueError: Không tìm thấy phần tử ${formatPyVal(argRes.value as PyVal)} trong kho ${listMut[1]}!`,
          };
        }
        arr.splice(idx, 1);
      }
    }
    steps.push({
      step: nextStep(),
      lineIdx: line.idx,
      varsSnapshot: snapshotVars(env),
      conditionText: `${listMut[1]}.${method}()`,
      outputText: formatPyVal(arr),
      action: `Cập nhật kho ${listMut[1]} → ${formatPyVal(arr)}`,
      crateValue: formatPyVal(arr),
      crateType: 'list',
      progressRatio,
    });
    return null;
  }

  const augM = txt.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*(\+=|-=)\s*(.+)$/);
  if (augM) {
    const vName = augM[1];
    if (!(vName in env)) return { code: 'NameError', msg: `Biến "${vName}" chưa được khởi tạo.` };
    const rhs = evalSafeExpr(augM[3], env, mockInputStr, funcs);
    if (rhs.error) return { code: rhs.errorCode || 'Error', msg: rhs.error };
    const delta = Number(rhs.value);
    env[vName] = augM[2] === '+=' ? Number(env[vName]) + delta : Number(env[vName]) - delta;
    steps.push({
      step: nextStep(),
      lineIdx: line.idx,
      varsSnapshot: snapshotVars(env),
      conditionText: `${vName} ${augM[2]} ${delta}`,
      outputText: outputs.join(' | ') || '—',
      action: `Cập nhật ${vName} = ${formatPyVal(env[vName])}`,
      crateValue: `+${delta}`,
      crateType: inferCrateType(env[vName]),
      progressRatio,
    });
    return null;
  }

  const assignM = txt.match(/^([^\s=]+)\s*=\s*(.+)$/);
  if (assignM) {
    const lhs = assignM[1].trim();
    if (PYTHON_KEYWORDS.has(lhs)) {
      return {
        code: 'SyntaxError',
        msg: `Tên biến "${lhs}" trùng từ khóa Python! Không thể đặt tên ngăn kệ bằng từ khóa.`,
      };
    }
    if (!isValidIdent(lhs)) {
      return {
        code: 'SyntaxError',
        msg: `Tên biến "${lhs}" không hợp lệ (không bắt đầu bằng chữ số hoặc chứa dấu trừ).`,
      };
    }
    const rhs = evalSafeExpr(assignM[2], env, mockInputStr, funcs);
    if (rhs.error) return { code: rhs.errorCode || 'Error', msg: rhs.error };
    env[lhs] = rhs.value as PyVal;
    steps.push({
      step: nextStep(),
      lineIdx: line.idx,
      varsSnapshot: snapshotVars(env),
      conditionText: `${lhs} = ${formatPyVal(env[lhs])}`,
      outputText: outputs.join(' | ') || '—',
      action: `Lưu ${lhs} = ${formatPyVal(env[lhs])}`,
      crateValue: formatPyVal(env[lhs]),
      crateType: inferCrateType(env[lhs]),
      progressRatio,
    });
    return null;
  }

  return { code: 'SyntaxError', msg: `Dòng ${line.idx + 1}: Lệnh "${txt}" chưa đúng cú pháp Python.` };
}
