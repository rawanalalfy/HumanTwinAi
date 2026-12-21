import { ApiStatusCard } from '@/components/ApiStatusCard';
import { Page, Txt } from '@/components/ui';
import { useHealth } from '@/lib/api';

export default function StatusScreen() {
  const health = useHealth();
  return (
    <Page intro="What the phone can reach right now.">
      <ApiStatusCard
        detailed
        health={health.data}
        isLoading={health.isLoading}
        isError={health.isError}
        onRetry={() => health.refetch()}
      />
      <Txt variant="caption">
        The knowledge graph is a research prototype and is not clinically validated. It covers 8 pilot medicines and 9
        allergen groups.
      </Txt>
    </Page>
  );
}
