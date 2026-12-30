import { useTranslation } from '@resgrid/i18n';
import { HStack, Pressable, Text, Textarea, TextareaInput, useThemeColors, View, VStack } from '@resgrid/ui';
import { AlertTriangle, ImagePlay, Send } from 'lucide-react-native';
import React, { useCallback, useState } from 'react';
import { Platform, type TextInputContentSizeChangeEvent } from 'react-native';

export interface MessageComposerProps {
  /** Resolving to false (a failed edit) puts the text back, unless something else was typed since. */
  onSend: (body: string, urgent: boolean) => void | Promise<boolean>;
  /** Read-only channel (locked, archived or frozen incident chat). */
  disabled?: boolean;
  placeholder?: string;
  /** Editing an existing message: prefilled and sent through `onSend` as the new body. */
  initialValue?: string;
  /** Hides the urgent toggle (assistant, edits). */
  allowUrgent?: boolean;
  onCancelEdit?: () => void;
  /** Opens the GIF picker; omit where GIFs cannot be sent (assistant). Hidden while editing. */
  onOpenGif?: () => void;
  maxLength?: number;
  /**
   * The bottom safe-area inset the composer pads while it is the bottom of the screen (`useBottomSafeAreaInset`): its
   * background runs under the home indicator, its controls stay above it. The screen passes the same value as part of
   * its BottomAnchoredKeyboardView `offset`, as the keyboard covers that inset.
   */
  bottomInset?: number;
  /** Shown above the input, e.g. the assistant's PII/PHI warning (`AiPromptWarning`). */
  notice?: React.ReactNode;
}

/** Padding under the composer's controls (py-2). */
const COMPOSER_PADDING_BOTTOM = 8;

/** One line of text and the field's padding: what the empty composer takes (its frame is 40). It grows to the frame's 128. */
const INPUT_MIN_HEIGHT = 38;

/**
 * The message composer (Responder baseline): multi-line input, urgent toggle, GIF picker, send. Sending clears the draft at once —
 * the message is queued through the outbox, so it shows as pending and is delivered when the connection allows.
 * Mounted inside a BottomAnchoredKeyboardView by the conversation screen.
 */
export const MessageComposer: React.FC<MessageComposerProps> = ({ onSend, disabled = false, placeholder, initialValue = '', allowUrgent = true, onCancelEdit, onOpenGif, maxLength = 4000, bottomInset = 0, notice }) => {
  const { t } = useTranslation();
  const colors = useThemeColors();
  const [text, setText] = useState(initialValue);
  const [urgent, setUrgent] = useState(false);
  // iOS and Android size a multi-line field by its text; a browser's <textarea> has a set height, so it follows the text here.
  const [contentHeight, setContentHeight] = useState(INPUT_MIN_HEIGHT);
  const inputStyle = { minHeight: INPUT_MIN_HEIGHT, ...(Platform.OS === 'web' ? { height: text ? contentHeight : INPUT_MIN_HEIGHT } : null) };
  const canSend = !disabled && text.trim().length > 0;

  const send = useCallback(() => {
    if (!canSend) return;
    const outcome = onSend(text.trim(), urgent);
    setText('');
    setUrgent(false);

    if (outcome) {
      void outcome.then((sent) => {
        if (!sent) setText((current) => (current === '' ? text : current));
      });
    }
  }, [canSend, onSend, text, urgent]);

  return (
    <VStack className="border-t border-outline-200 bg-background-0 px-3 pt-2" style={{ paddingBottom: COMPOSER_PADDING_BOTTOM + bottomInset }} testID="chat-composer">
      {notice ?? null}
      {urgent ? <Text className="mb-1 text-xs font-semibold text-error-600">{t('chat.urgent_will_send')}</Text> : null}
      {onCancelEdit ? (
        <HStack className="mb-1 items-center justify-between">
          <Text className="text-xs font-semibold text-typography-600">{t('chat.edit_message')}</Text>
          <Pressable onPress={onCancelEdit} accessibilityRole="button" testID="chat-composer-cancel-edit">
            <Text className="text-xs text-primary-600">{t('common.cancel')}</Text>
          </Pressable>
        </HStack>
      ) : null}
      <HStack space="sm" className="items-end">
        {allowUrgent && !onCancelEdit ? (
          <Pressable
            testID="chat-composer-urgent"
            onPress={() => setUrgent((value) => !value)}
            disabled={disabled}
            accessibilityRole="switch"
            accessibilityState={{ checked: urgent, disabled }}
            accessibilityLabel={t('chat.urgent')}
            className={`mb-1 size-9 items-center justify-center rounded-full ${urgent ? 'bg-error-500' : 'bg-background-100'}`}
          >
            <AlertTriangle size={16} color={urgent ? colors.textInverse : colors.token('typography-500')} />
          </Pressable>
        ) : null}
        {onOpenGif && !onCancelEdit ? (
          <Pressable
            testID="chat-composer-gif"
            onPress={onOpenGif}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityState={{ disabled }}
            accessibilityLabel={t('chat.add_gif')}
            className="mb-1 size-9 items-center justify-center rounded-full bg-background-100"
          >
            <ImagePlay size={16} color={colors.token('typography-500')} />
          </Pressable>
        ) : null}
        <View className="flex-1">
          <Textarea size="sm" className="h-auto max-h-32 min-h-[40px]" isDisabled={disabled}>
            <TextareaInput
              className="flex-initial"
              style={inputStyle}
              onContentSizeChange={(event: TextInputContentSizeChangeEvent) => setContentHeight(Math.ceil(event.nativeEvent.contentSize.height))}
              testID="chat-composer-input"
              value={text}
              onChangeText={setText}
              placeholder={placeholder ?? t('chat.type_a_message')}
              maxLength={maxLength}
              accessibilityLabel={t('chat.type_a_message')}
            />
          </Textarea>
        </View>
        <Pressable
          testID="chat-composer-send"
          onPress={send}
          disabled={!canSend}
          accessibilityRole="button"
          accessibilityState={{ disabled: !canSend }}
          accessibilityLabel={onCancelEdit ? t('chat.save') : t('chat.send')}
          className={`mb-1 size-9 items-center justify-center rounded-full ${canSend ? 'bg-primary-500' : 'bg-background-200'}`}
        >
          <Send size={16} color={canSend ? colors.textInverse : colors.token('typography-500')} />
        </Pressable>
      </HStack>
    </VStack>
  );
};
