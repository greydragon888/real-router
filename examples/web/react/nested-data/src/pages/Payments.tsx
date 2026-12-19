import { useRoute } from "@real-router/react";

import { errorKey, orderId, paymentsKey } from "../data";
import { useStoreValue } from "../useStoreValue";
import { Loading } from "./Loading";

import type { Payment } from "../../../../../shared/api";
import type { JSX } from "react";

export function Payments(): JSX.Element {
  const { route } = useRoute();
  const key = paymentsKey(orderId(route.params));
  const payments = useStoreValue(key) as Payment[] | undefined;
  const error = useStoreValue(errorKey(key)) as string | null | undefined;

  if (error) {
    return <p>Error: {error}</p>;
  }

  if (payments === undefined) {
    return <Loading what="payments" />;
  }

  if (payments.length === 0) {
    return <p>No payments.</p>;
  }

  return (
    <table aria-label="Payments">
      <tbody>
        {payments.map((payment) => (
          <tr key={payment.id}>
            <td>{payment.date}</td>
            <td>{payment.method}</td>
            <td>
              {payment.amount < 0
                ? `refund $${-payment.amount}`
                : `$${payment.amount}`}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
