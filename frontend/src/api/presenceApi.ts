import type { UserStatus } from "../types/userStatusType";

export async function getUserStatus(userId: number): Promise<UserStatus> {
	try {
		const response = await fetch(`/api/presence/${userId}`, {
			method: "GET",
			headers: { "Content-Type": "application/json" },
		});
		const data = (await response.json()) as { status: UserStatus };
		return data.status;
	} catch (error) {
		console.error("Failed get User Status :", error);
		return "offline";
	}
}
