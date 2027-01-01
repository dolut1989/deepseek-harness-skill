"""Local numbers only. Never read Codex sessions, chat text or credentials."""
import base64,functools,time,uuid
from setup_models import DEFAULT,FILES,sha

@functools.lru_cache(maxsize=1)
def encoding():
    import tiktoken
    from tiktoken_ext.openai_public import o200k_base
    path=DEFAULT/'o200k_base.tiktoken'
    if sha(path)!=FILES[path.name][1]:raise ValueError('dictionary-check')
    ranks={base64.b64decode(k):int(v) for k,v in (line.split() for line in path.read_bytes().splitlines())}
    # Use the installed package's regex with a local, pinned vocabulary. No download.
    from unittest.mock import patch
    with patch('tiktoken_ext.openai_public.load_tiktoken_bpe',return_value=ranks):
        return tiktoken.Encoding(**o200k_base())

def count(rows,answer):
    try:
        tok=encoding()
        return dict(source=sum(len(tok.encode_ordinary(r['text'])) for r in rows),
                    returned=len(tok.encode_ordinary(answer)))
    except Exception:
        return None

def aggregate(rows,hits,before=None,after=None):
    rows=list(rows)
    usage=[s['usage'] for s in rows if s.get('usage')]
    estimates=[s['estimate'] for s in rows if s.get('estimate')]
    source=sum(s['source'] for s in estimates)
    answer=sum(s['returned'] for s in estimates)
    measured=None if before is None else dict(before=before,after=after,difference=before-after)
    return dict(collected_jobs=len(rows),provider_jobs=len(usage),cache_hits=hits[0],
        deepseek_reported={k:sum(u[k] for u in usage) for k in usage[0]} if usage else None,
        deepseek_repeat_estimate=hits[1],hits_with_usage=hits[2],
        codex_measured_by_user=measured,estimate_jobs=len(estimates),
        codex_text_estimate=dict(source=source,returned=answer,difference=source-answer) if estimates else None)

def render(data,folder):
    def fmt(v):
        return 'нет замеров' if v is None else f'{v:,}'.replace(',',' ')
    ds=data['deepseek_reported'] or {}
    cx=data['codex_measured_by_user'] or {}
    est=data['codex_text_estimate'] or {}
    cards=[('DeepSeek · измерено',sum(ds.values()) if ds else None,'Всего токенов, включая чтение и запись кэша'),
           ('Codex · по вашим замерам',cx.get('difference'),'До минус после, только по введённым значениям'),
           ('Локальный кэш',data['cache_hits'],'Выдачи без повторной отправки'),
           ('DeepSeek · оценка',data['deepseek_repeat_estimate'],'Сколько стоили бы повторы при той же длине ответа и контекста'),
           ('Codex · оценка текста',est.get('difference'),'Строки документа минус краткий ответ, o200k_base')]
    details=[('Задания с данными DeepSeek',data['provider_jobs']),('Задания с оценкой текста',data['estimate_jobs']),
       ('Повторы с замером исходного запроса',data['hits_with_usage']),
       ('Вход DeepSeek',ds.get('inputTokens')),('Чтение кэша DeepSeek',ds.get('cacheReadTokens')),
       ('Запись кэша DeepSeek',ds.get('cacheWriteTokens')),('Выход DeepSeek',ds.get('outputTokens')),
       ('Замер Codex до',cx.get('before')),('Замер Codex после',cx.get('after')),
       ('Исходные фрагменты',est.get('source')),('Ответы с цитатами',est.get('returned'))]
    body=''.join(f'<article>{name}<strong>{fmt(v)}</strong><small>{note}</small></article>' for name,v,note in cards)
    table=''.join(f'<tr><td>{label}</td><td>{fmt(v)}</td></tr>' for label,v in details)
    doc="""<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Расход токенов</title><style>
body{max-width:980px;margin:4vh auto;padding:0 18px;font:16px/1.5 system-ui;color:#142f3a;background:#f4f6f5}
main{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:12px}
article,table{background:white;border-radius:12px;padding:18px}strong{font-size:1.75rem;color:#006654;display:block}
small,p{color:#405967}table{width:100%;margin-top:20px}td{border-bottom:1px solid #dfe7ea}
td+td{text-align:right;font-variant-numeric:tabular-nums}</style><h1>Расход токенов</h1>"""
    doc+=f"<p>Документы · текущий проект · {data['scope']} · за всё время до {time.strftime('%Y-%m-%d %H:%M')}</p>"
    doc+='<main>'+body+'</main><table>'+table+'</table><p>Оценки разделены по моделям. Отрицательное значение означает рост. Процент недельного лимита по этим цифрам определить нельзя. Похожие ответы сюда не входят.</p></html>'
    out=folder/('report-'+uuid.uuid4().hex+'.html')
    with out.open('x',encoding='utf-8') as file:file.write(doc)
    return str(out)
