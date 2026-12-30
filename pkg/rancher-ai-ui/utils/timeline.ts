import { Message, MessageTimelineItem } from '../types';

/**
 * Adds an item to the timeline of a message, below the text that the message has at this moment.
 */
export function addTimelineItem(message: Message, item: Omit<MessageTimelineItem, 'textOffset'>) {
  message.timeline = [
    ...(message.timeline || []),
    {
      ...item,
      textOffset: message.messageContent?.length || 0,
    }
  ];
}
