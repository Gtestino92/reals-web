import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { replyPreview, revealCitation, ReplyQuote } from './ReplyQuote';
import type { Message } from './contracts';

it.each([
  {senderId:'me',label:'Vos'}, {senderId:'them',label:'María'}, {senderId:null,label:'Respuesta'},
])('uses quoted sender metadata for $label without inferring missing authors',({senderId,label})=>{
  const quote:NonNullable<Message['replyTo']>={type:'MESSAGE',targetId:'x',senderId,previewText:'Texto original'};
  render(<ReplyQuote {...replyPreview(quote,'me','them','María')}/>);expect(screen.getByText(label)).toBeVisible();
});
it.each([
  [24000, 'Mensaje de audio (0:24)'],
  [65000, 'Mensaje de audio (1:05)'],
  [null, 'Mensaje de audio'],
] as const)('formats quoted audio duration %s', (audioDurationMillis, expected) => {
  const citation: NonNullable<Message['replyTo']> = {
    type: 'MESSAGE',
    targetId: 'audio',
    messageType: 'AUDIO',
    previewText: null,
    audioDurationMillis,
  };

  render(<ReplyQuote {...replyPreview(citation, 'me', 'them', 'Maria')}/>);

  expect(screen.getByText(expected)).toBeVisible();
});

it('labels question and audio explicitly and renders unsafe-looking text safely',()=>{
  expect(replyPreview({type:'GUIDANCE_QUESTION',targetId:'q',previewText:'¿Qué te inspira?'},'me','them','María').label).toBe('Pregunta');
  expect(replyPreview({type:'MESSAGE',targetId:'a',previewText:null,messageType:'AUDIO'},'me','them','María').text).toBe('Mensaje de audio');
  render(<ReplyQuote label="María" text="<img src=x onerror=bad>"/>);expect(screen.getByText('<img src=x onerror=bad>')).toBeVisible();expect(document.querySelector('img')).toBeNull();
});

it('finds the typed target inside this chat and scrolls only its timeline', () => {
  const view = render(<section><aside data-question-id="same"/><ol><li data-message-id="same"><audio/></li></ol></section>);
  const root = view.container, list = screen.getByRole('list'), target = screen.getByRole('listitem');
  const following = {current:true};
  Object.defineProperty(list,'scrollHeight',{value:1000});
  Object.defineProperty(list,'clientHeight',{value:100});
  expect(revealCitation(root,list,following,{type:'MESSAGE',targetId:'same'})).toBe(true);
  expect(target).toHaveClass('chat-citation-highlight');
  expect(following.current).toBe(false);
  expect(revealCitation(root,list,following,{type:'GUIDANCE_QUESTION',targetId:'same'})).toBe(true);
  expect(screen.getByRole('complementary')).toHaveClass('chat-citation-highlight');
  expect(revealCitation(root,list,following,{type:'MESSAGE',targetId:'missing'})).toBe(false);
});
