"""Local-only semantic retrieval. Suggestions never replace or write exact answers."""
import math,re,functools
from setup_models import DEFAULT,FILES,sha

def numbers(text):
    return re.findall(r'(?<!\w)[+-]?\d+(?:[.,]\d+)?%?',text.casefold())

def polarity(text):
    return bool(re.search(r'\b(не|нет|нельзя|без|запрещ\w*|not|never|no|without|except|cannot|exclude\w*)\b',text.casefold()))

def tokens(text):
    return set(re.findall(r'\w{3,}',text.casefold()))-{'the','who','how','where','and','или','что','для','как','какой'}

@functools.lru_cache(maxsize=1)
def model():
    import numpy as np
    import onnxruntime as ort
    from tokenizers import Tokenizer
    for name in ('tokenizer.json','model.onnx'):
        if sha(DEFAULT/name)!=FILES[name][1]:raise ValueError('model-check')
    tok=Tokenizer.from_file(str(DEFAULT/'tokenizer.json'))
    tok.enable_truncation(max_length=128)
    tok.enable_padding(pad_id=tok.token_to_id('<pad>') or 0)
    opts=ort.SessionOptions()
    opts.intra_op_num_threads=2
    sess=ort.InferenceSession(str(DEFAULT/'model.onnx'),sess_options=opts,providers=['CPUExecutionProvider'])
    def encode(texts):
        batch=tok.encode_batch(texts)
        mask=np.array([v.attention_mask for v in batch],dtype=np.int64)
        vals={'input_ids':np.array([v.ids for v in batch],dtype=np.int64),'attention_mask':mask,
              'token_type_ids':np.zeros_like(mask)}
        out=sess.run(None,{k.name:vals[k.name] for k in sess.get_inputs()})[0]
        if out.ndim==3:out=(out*mask[:,:,None]).sum(axis=1)/mask.sum(axis=1,keepdims=True)
        return (out/np.maximum(np.linalg.norm(out,axis=1,keepdims=True),1e-8)).tolist()
    return encode

def rank(question,items,encode=None):
    rows=[item for item in items if question!=item['question'] and
          numbers(question)==numbers(item['question']) and polarity(question)==polarity(item['question'])]
    if not rows:return 'no-candidates',[]
    a=tokens(question)
    scores=[]
    backend='multilingual-minilm'
    try:
        encode=encode or model()
        q=encode([question])[0]
        for i in range(0,len(rows),16):
            vectors=encode([item['question'] for item in rows[i:i+16]])
            scores.extend(sum(x*y for x,y in zip(q,v)) for v in vectors)
    except (ImportError,OSError,ValueError,RuntimeError):
        backend='lexical-only'
        scores=[None]*len(rows)
    matches=[]
    for row,cos in zip(rows,scores):
        b=tokens(row['question'])
        overlap=len(a & b)/max(1,len(a | b))
        if cos is None:
            if overlap<0.5 or len(a & b)<2:continue
            score=overlap
        else:
            if not math.isfinite(cos) or cos<0.66:continue
            score=.92*cos+.08*overlap
        matches.append(dict(row,similarity=round(score,3)))
    return backend,sorted(matches,key=lambda item:-item['similarity'])[:3]
