import { BackHeader, Screen, StateMessage } from "@/ui/layout"

export function NoAccess({ title }: { title: string }) {
	return (
		<Screen header={<BackHeader title={title} />}>
			<StateMessage icon="lock" text="Your account does not have access to this page" />
		</Screen>
	)
}
