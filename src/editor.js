import {EditorView,lineNumbers,keymap,drawSelection} from '@codemirror/view';
import {history,defaultKeymap,historyKeymap,indentWithTab} from '@codemirror/commands';
import {EditorState} from '@codemirror/state';
import {StreamLanguage,LRLanguage,syntaxHighlighting,HighlightStyle} from '@codemirror/language';
import {tags as t} from '@lezer/highlight';
import {parser as rust} from '@lezer/rust';
import {parser as python} from '@lezer/python';
import {sql,PostgreSQL} from '@codemirror/lang-sql';

export const modes={
  python:LRLanguage.define({parser:python}),rust:LRLanguage.define({parser:rust}),
  sql:sql({dialect:PostgreSQL}),
  ddir:StreamLanguage.define({
    token(s) {
      if(s.eatSpace()) return null;
      if(s.match('--')){s.skipToEnd();return 'comment';}
      if(s.match(/^"(?:[^"\\]|\\.)*"/)) return 'string';
      if(s.match(/^(let|input|output|enum|call|set|loop|region)\b/)) return 'keyword';
      if(s.match(/^(map|filter|distinct|join|arrange|reduce|mul|add|sub|gt|lt|eq|negate|fold_add|enlist|le|ge|ne)\b/)) return 'propertyName';
      if(s.match(/^\d+/)) return 'number';
      if(!s.match(/^\w+/)) s.next();
      return null;
    },
  }),
};
const style=syntaxHighlighting(HighlightStyle.define([
  {tag:[t.keyword,t.typeName],color:'#ffbe7e'},
  {tag:[t.string,t.number,t.bool],color:'#ade9c1'},
  {tag:[t.propertyName,t.function(t.variableName),t.operator],color:'#a8d6ff'},
  {tag:t.comment,color:'#9abfb4',fontStyle:'italic'},
]));
export function editor(parent,onChange,run) {
  const view=new EditorView({parent});
  return {
    text:()=>view.state.doc.toString(),
    load(language,doc) {
      view.setState(EditorState.create({doc,extensions:[
        lineNumbers(),EditorView.lineWrapping,drawSelection(),history(),style,modes[language],
        EditorView.theme({},{dark:true}),
        EditorView.contentAttributes.of({'aria-label':'Flow code',spellcheck:'false'}),
        keymap.of([...['Ctrl-Enter','Meta-Enter'].map(key=>({key,run(){run();return true;}})),indentWithTab,...defaultKeymap,...historyKeymap]),
        EditorView.updateListener.of(update=>{if(update.docChanged) onChange();}),
      ]}));
    },
  };
}
