import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { useCreateSite } from '@/api/circles';
import { Button, FormScreen, Text } from '@/components/ui';
import { FieldGroup, GroupedField } from '@/features/onboarding/grouped-fields';

/** A site is one network: one agent watches it. */
export default function NewSiteScreen() {
  const { circle } = useLocalSearchParams<{ circle: string }>();
  const create = useCreateSite(circle);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  function submit() {
    if (!name.trim()) {
      setError('Name the network, for example “Home” or “Lab 3”.');
      return;
    }
    setError(null);
    create.mutate(name, {
      onSuccess: (site) => router.replace({ pathname: '/onboarding/pair', params: { site: site.id } }),
      onError: (e) => setError(e.message),
    });
  }

  return (
    <FormScreen>
      <Text role="body" color="text2">
        A site is one network, like your home Wi-Fi or a lab. Next you’ll pair the KinLAN Agent
        with it.
      </Text>
      <Text role="body" color="text2">
        The KinLAN Agent is a small program on a Windows PC on this network. It does the checking.
      </Text>
      <FieldGroup>
        <GroupedField
          label="Site name"
          value={name}
          onChangeText={setName}
          error={error}
          placeholder="Home"
          autoCapitalize="words"
          returnKeyType="go"
          onSubmitEditing={submit}
        />
      </FieldGroup>
      <Button label="Continue" onPress={submit} loading={create.isPending} />
    </FormScreen>
  );
}
