import { useTasksStore } from '@resgrid/data';
import { ProtectedLabel } from '@resgrid/features/data-protection';
import { useTranslation } from '@resgrid/i18n';
import { DepartmentTaskFilePurpose, type DepartmentTaskFileView } from '@resgrid/models';
import { Button, ButtonText, ImageViewer, Pressable, Text, VStack } from '@resgrid/ui';
import React, { useMemo, useState } from 'react';
import { Image, StyleSheet } from 'react-native';

export interface TaskFilesProps {
  files: readonly DepartmentTaskFileView[];
}

/**
 * The task's files (SM10b): the completion photo and attachments. A photo loads on request, into memory only, and opens full screen;
 * a PDF shows its name; a name withheld without the ADP grant shows the protected label; a file stored unscanned says so.
 */
export const TaskFiles: React.FC<TaskFilesProps> = ({ files }) => {
  const { t } = useTranslation();
  const images = useTasksStore((state) => state.imagesById);
  const [viewing, setViewing] = useState<{ uri: string; name: string } | null>(null);
  const viewingSource = useMemo(() => (viewing ? { uri: viewing.uri } : null), [viewing]);

  if (files.length === 0) return null;

  return (
    <VStack space="xs" testID="task-files">
      <Text className="font-semibold text-typography-900" accessibilityRole="header">
        {t('tasks.files')}
      </Text>
      {files.map((file) => {
        const uri = images[file.Id];
        const name = file.NameRedacted ? t('tasks.files') : file.FileName || t('tasks.files');
        const label = file.Purpose === DepartmentTaskFilePurpose.Completion ? t('tasks.file_completion') : null;

        return (
          <VStack key={file.Id} space="xs" className="border-b border-outline-100 pb-2" testID={`task-file-${file.Id}`}>
            {label ? (
              <Text size="sm" className="text-typography-600">
                {label}
              </Text>
            ) : null}
            {file.NameRedacted ? <ProtectedLabel size="sm" testID={`task-file-${file.Id}-protected`} /> : null}
            {file.ContentType.startsWith('image/') ? (
              uri ? (
                <Pressable onPress={() => setViewing({ uri, name })} accessibilityRole="imagebutton" accessibilityLabel={name} testID={`task-file-open-${file.Id}`}>
                  <Image source={{ uri }} style={styles.image} resizeMode="contain" accessibilityLabel={name} testID={`task-file-image-${file.Id}`} />
                </Pressable>
              ) : (
                <Button variant="link" size="sm" className="min-h-[44px] self-start" onPress={() => void useTasksStore.getState().fetchFileImage(file.Id)} testID={`task-file-view-${file.Id}`}>
                  <ButtonText>{file.NameRedacted ? t('tasks.file_view') : t('tasks.file_view_named', { name })}</ButtonText>
                </Button>
              )
            ) : file.NameRedacted ? null : (
              <Text className="text-typography-700">{name}</Text>
            )}
            {file.NotScanned ? (
              <Text size="sm" className="text-typography-500">
                {t('tasks.file_not_scanned')}
              </Text>
            ) : null}
          </VStack>
        );
      })}
      <ImageViewer source={viewingSource} caption={viewing?.name || undefined} label={viewing?.name || t('tasks.files')} onClose={() => setViewing(null)} testID="task-file-viewer" />
    </VStack>
  );
};

const styles = StyleSheet.create({
  image: { width: '100%', height: 220, borderRadius: 8 },
});
