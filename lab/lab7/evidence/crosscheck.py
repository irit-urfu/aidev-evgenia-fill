import datetime
import json
import random
import subprocess
import sys

rng = random.Random(67)
valid_cases = []

for index in range(67):
    year = rng.randint(1990, 2090)
    month = rng.randint(1, 12)
    day = rng.randint(1, 28)
    start = datetime.date(year, month, day)
    end = start + datetime.timedelta(days=rng.randint(0, 67))
    expected = []
    current = start
    while current <= end:
        expected.append(current.isoformat())
        current += datetime.timedelta(days=1)
    valid_cases.append({'start': start.isoformat(), 'end': end.isoformat(), 'expected': expected})

invalid_cases = [
    {'start': '2026-02-29', 'end': '2026-03-01', 'field': 'startDate', 'message': 'Некорректная дата'},
    {'start': '2026-11-31', 'end': '2026-12-02', 'field': 'startDate', 'message': 'Некорректная дата'},
    {'start': '2026-11-01', 'end': '2026-11-1', 'field': 'endDate', 'message': 'Некорректная дата'},
    {'start': '', 'end': '2026-11-01', 'field': 'startDate', 'message': 'Некорректная дата'},
    {'start': '2026-11-01', 'end': '', 'field': 'endDate', 'message': 'Некорректная дата'},
    {'start': '2026-11-30', 'end': '2026-11-01', 'field': 'endDate', 'message': 'Дата окончания не может быть раньше даты начала'},
]

program = '''
import { getTripDays } from './server/src/domain/trip-date-range.ts';
let input = '';
for await (const chunk of process.stdin) input += chunk;
const cases = JSON.parse(input);
const results = cases.map(c => {
  try { return { days: getTripDays(c.start, c.end) }; }
  catch (e) { return { error: { code: e.code, field: e.field, message: e.message } }; }
});
process.stdout.write(JSON.stringify(results));
'''

cases = valid_cases + invalid_cases
result = subprocess.run(
    ['node', '--experimental-strip-types', '--input-type=module', '-e', program],
    input=json.dumps(cases), text=True, capture_output=True, check=True
)
actual = json.loads(result.stdout)
errors = []

for index, case in enumerate(valid_cases):
    if actual[index] != {'days': case['expected']}:
        errors.append(f'valid #{index + 1}: expected {case["expected"]}, got {actual[index]}')

for index, case in enumerate(invalid_cases, len(valid_cases)):
    expected = {'error': {'code': 'INVALID_DATE_RANGE', 'field': case['field'], 'message': case['message']}}
    if actual[index] != expected:
        errors.append(f'invalid #{index + 1}: expected {expected}, got {actual[index]}')

print('Independent Python datetime oracle, seed=67')
print(f'Valid calendar cases: {len(valid_cases)}')
print(f'Invalid input cases: {len(invalid_cases)}')
print(f'Mismatches: {len(errors)}')
for message in errors:
    print(message)
sys.exit(1 if errors else 0)
